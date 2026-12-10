use serde_yaml_ng::Value;
use zis_model::{ContactLink, FormField, FormFieldKind, FormOption, IssueTemplate, IssueTemplates};

fn text(v: Option<&Value>) -> Option<String> {
    match v? {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    }
    .map(|s| s.trim_end().to_string())
    .filter(|s| !s.trim().is_empty())
}

fn title(v: Option<&Value>) -> Option<String> {
    match v? {
        Value::String(s) if !s.trim().is_empty() => Some(s.trim_start().to_string()),
        _ => None,
    }
}

fn flag(v: Option<&Value>) -> bool {
    match v {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => s.eq_ignore_ascii_case("true"),
        _ => false,
    }
}

fn list(v: Option<&Value>) -> Vec<String> {
    match v {
        Some(Value::Sequence(items)) => {
            items.iter().filter_map(|i| text(Some(i))).map(|s| s.trim().to_string()).collect()
        }
        Some(Value::String(s)) => {
            s.split(',').map(str::trim).filter(|s| !s.is_empty()).map(str::to_string).collect()
        }
        _ => Vec::new(),
    }
}

fn get<'a>(v: &'a Value, key: &str) -> Option<&'a Value> {
    v.as_mapping()?.get(key)
}

fn field(index: usize, element: &Value) -> Option<FormField> {
    let kind = match text(get(element, "type"))?.to_ascii_lowercase().as_str() {
        "markdown" => FormFieldKind::Markdown,
        "input" => FormFieldKind::Input,
        "textarea" => FormFieldKind::Textarea,
        "dropdown" => FormFieldKind::Dropdown,
        "checkboxes" => FormFieldKind::Checkboxes,
        _ => return None,
    };
    let attrs = get(element, "attributes").cloned().unwrap_or(Value::Null);
    let label = text(get(&attrs, "label")).unwrap_or_default();
    if kind != FormFieldKind::Markdown && label.is_empty() {
        return None;
    }
    let options = match kind {
        FormFieldKind::Dropdown => list(get(&attrs, "options"))
            .into_iter()
            .map(|label| FormOption { label, required: false })
            .collect(),
        FormFieldKind::Checkboxes => match get(&attrs, "options") {
            Some(Value::Sequence(items)) => items
                .iter()
                .filter_map(|o| match o {
                    Value::String(s) => Some(FormOption { label: s.clone(), required: false }),
                    other => Some(FormOption {
                        label: text(get(other, "label"))?,
                        required: get(other, "required").is_some_and(|r| flag(Some(r))),
                    }),
                })
                .collect(),
            _ => Vec::new(),
        },
        _ => Vec::new(),
    };
    if matches!(kind, FormFieldKind::Dropdown | FormFieldKind::Checkboxes) && options.is_empty() {
        return None;
    }
    Some(FormField {
        kind,
        id: text(get(element, "id")).unwrap_or_else(|| format!("field-{index}")),
        label,
        description: text(get(&attrs, "description")),
        placeholder: text(get(&attrs, "placeholder")),
        value: text(get(&attrs, "value")),
        render: text(get(&attrs, "render")),
        required: get(element, "validations").is_some_and(|v| flag(get(v, "required"))),
        multiple: flag(get(&attrs, "multiple")),
        default_index: get(&attrs, "default").and_then(Value::as_i64),
        options,
    })
}

fn form(file: &str, source: &str) -> Option<IssueTemplate> {
    let doc: Value = serde_yaml_ng::from_str(source).ok()?;
    let name = text(get(&doc, "name"))?;
    let fields: Vec<FormField> = match get(&doc, "body") {
        Some(Value::Sequence(items)) => items.iter().enumerate().filter_map(|(i, e)| field(i, e)).collect(),
        _ => Vec::new(),
    };
    if fields.is_empty() {
        return None;
    }
    Some(IssueTemplate {
        file: file.to_string(),
        name,
        about: text(get(&doc, "description")),
        title: title(get(&doc, "title")),
        labels: list(get(&doc, "labels")),
        body: None,
        fields,
    })
}

fn front_matter(source: &str) -> (Option<Value>, &str) {
    let trimmed = source.trim_start_matches('\u{feff}');
    let Some(rest) = trimmed.strip_prefix("---") else { return (None, trimmed) };
    let rest = rest.trim_start_matches([' ', '\t']);
    let Some(rest) = rest.strip_prefix('\n').or_else(|| rest.strip_prefix("\r\n")) else {
        return (None, trimmed);
    };
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        if line.trim_end() == "---" {
            let meta = serde_yaml_ng::from_str(&rest[..offset]).ok();
            return (meta, &rest[offset + line.len()..]);
        }
        offset += line.len();
    }
    (None, trimmed)
}

fn markdown(file: &str, source: &str) -> IssueTemplate {
    let (meta, body) = front_matter(source);
    let meta = meta.unwrap_or(Value::Null);
    let fallback = file.trim_end_matches(".md").trim_end_matches(".MD").replace(['_', '-'], " ");
    let body = body.trim_start_matches(['\r', '\n']).trim_end().to_string();
    IssueTemplate {
        file: file.to_string(),
        name: text(get(&meta, "name")).unwrap_or(fallback),
        about: text(get(&meta, "about")),
        title: title(get(&meta, "title")),
        labels: list(get(&meta, "labels")),
        body: (!body.is_empty()).then_some(body),
        fields: Vec::new(),
    }
}

fn config(source: &str, out: &mut IssueTemplates) {
    let Ok(doc) = serde_yaml_ng::from_str::<Value>(source) else { return };
    if let Some(v) = get(&doc, "blank_issues_enabled") {
        out.blank_allowed = flag(Some(v));
    }
    if let Some(Value::Sequence(links)) = get(&doc, "contact_links") {
        out.contact_links = links
            .iter()
            .filter_map(|l| {
                let url = text(get(l, "url"))?;
                if !(url.starts_with("https://") || url.starts_with("http://")) {
                    return None;
                }
                Some(ContactLink {
                    name: text(get(l, "name")).unwrap_or_else(|| url.clone()),
                    url,
                    about: text(get(l, "about")),
                })
            })
            .collect();
    }
}

pub fn parse(mut files: Vec<(String, String)>) -> IssueTemplates {
    files.sort_by_key(|a| a.0.to_lowercase());
    files.dedup_by(|a, b| a.0.eq_ignore_ascii_case(&b.0));
    let mut out = IssueTemplates { blank_allowed: true, ..Default::default() };
    for (name, source) in &files {
        let lower = name.to_lowercase();
        if lower == "config.yml" || lower == "config.yaml" {
            config(source, &mut out);
        } else if lower.ends_with(".yml") || lower.ends_with(".yaml") {
            if let Some(t) = form(name, source) {
                out.templates.push(t);
            }
        } else if lower.ends_with(".md") {
            out.templates.push(markdown(name, source));
        }
    }
    out
}
