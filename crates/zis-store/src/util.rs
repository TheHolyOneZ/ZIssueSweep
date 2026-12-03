use std::rc::Rc;

use rusqlite::types::Value;

pub fn id_array(ids: &[i64]) -> Rc<Vec<Value>> {
    Rc::new(ids.iter().copied().map(Value::from).collect())
}

pub fn text_array<S: AsRef<str>>(items: &[S]) -> Rc<Vec<Value>> {
    Rc::new(items.iter().map(|s| Value::from(s.as_ref().to_string())).collect())
}

pub fn repo_hue(full_name: &str) -> i32 {
    let mut h: u32 = 2166136261;
    for unit in full_name.to_lowercase().encode_utf16() {
        h ^= unit as u32;
        h = h.wrapping_mul(16777619);
    }
    (h % 360) as i32
}

pub fn bool_i(b: bool) -> i64 {
    i64::from(b)
}

pub fn snippet(text: &str, max: usize) -> String {
    let mut out = String::with_capacity(max.min(text.len()));
    let mut last_space = false;
    for ch in text.chars() {
        let c = if ch.is_whitespace() { ' ' } else { ch };
        if c == ' ' {
            if last_space || out.is_empty() {
                continue;
            }
            last_space = true;
        } else {
            last_space = false;
        }
        out.push(c);
        if out.chars().count() >= max {
            out.push('…');
            break;
        }
    }
    out.trim_end().to_string()
}

pub fn markdown_to_html(md: &str) -> String {
    use pulldown_cmark::{Options, Parser, html};
    let opts = Options::ENABLE_TABLES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_FOOTNOTES
        | Options::ENABLE_GFM;
    let mut out = String::with_capacity(md.len() + md.len() / 4);
    html::push_html(&mut out, Parser::new_ext(md, opts));
    out
}

pub fn markdown_to_text(md: &str) -> String {
    use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
    let opts = Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS;
    let mut out = String::with_capacity(md.len().min(64 * 1024));
    let mut image = 0usize;
    let space = |out: &mut String| {
        if !out.is_empty() && !out.ends_with(' ') {
            out.push(' ');
        }
    };
    for event in Parser::new_ext(md, opts) {
        match event {
            Event::Start(Tag::Image { .. }) => image += 1,
            Event::End(TagEnd::Image) => image = image.saturating_sub(1),
            _ if image > 0 => {}
            Event::Text(t) | Event::Code(t) => out.push_str(&t),
            Event::Html(h) | Event::InlineHtml(h) => {
                let text = strip_html(&h);
                if !text.trim().is_empty() {
                    space(&mut out);
                    out.push_str(text.trim());
                    space(&mut out);
                }
            }
            Event::SoftBreak | Event::HardBreak | Event::Rule => space(&mut out),
            Event::End(
                TagEnd::Paragraph
                | TagEnd::Heading(_)
                | TagEnd::Item
                | TagEnd::CodeBlock
                | TagEnd::TableCell
                | TagEnd::TableRow
                | TagEnd::BlockQuote(_),
            ) => space(&mut out),
            _ => {}
        }
    }
    let mut collapsed = String::with_capacity(out.len());
    for word in out.split_whitespace() {
        if !collapsed.is_empty() {
            collapsed.push(' ');
        }
        collapsed.push_str(word);
    }
    collapsed
}

fn strip_html(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(lt) = rest.find('<') {
        out.push_str(&rest[..lt]);
        let tail = &rest[lt..];
        if tail.starts_with("<!--") {
            rest = tail.find("-->").map_or("", |e| &tail[e + 3..]);
            continue;
        }
        let tagish = tail[1..]
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic() || c == '/' || c == '!' || c == '?');
        if !tagish {
            out.push('<');
            rest = &tail[1..];
            continue;
        }
        let (inner, end) = match tail.find('>') {
            Some(e) => (&tail[1..e], e + 1),
            None => (&tail[1..], tail.len()),
        };
        let name: String = inner
            .trim_start_matches('/')
            .chars()
            .take_while(char::is_ascii_alphanumeric)
            .collect::<String>()
            .to_ascii_lowercase();
        rest = &tail[end..];
        if matches!(name.as_str(), "script" | "style") && !tail.starts_with("</") {
            let close = format!("</{name}");
            rest = rest.to_ascii_lowercase().find(&close).map_or("", |i| {
                let after = &rest[i..];
                after.find('>').map_or("", |e| &after[e + 1..])
            });
            continue;
        }
        if matches!(
            name.as_str(),
            "br" | "p" | "div" | "li" | "tr" | "td" | "th" | "h1" | "h2" | "h3" | "h4" | "summary"
        ) {
            out.push(' ');
        }
    }
    out.push_str(rest);
    out.replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&")
}

pub fn mentions(text: &str, login: &str) -> bool {
    if login.is_empty() {
        return false;
    }
    let needle = format!("@{}", login.to_ascii_lowercase());
    let hay = text.to_ascii_lowercase();
    let mut start = 0;
    while let Some(pos) = hay[start..].find(&needle) {
        let abs = start + pos;
        let before_ok = abs == 0 || !hay.as_bytes()[abs - 1].is_ascii_alphanumeric();
        let end = abs + needle.len();
        let after_ok = end >= hay.len() || {
            let b = hay.as_bytes()[end];
            !(b.is_ascii_alphanumeric() || b == b'-')
        };
        if before_ok && after_ok {
            return true;
        }
        start = end;
    }
    false
}

pub fn reply_marker(body: &str) -> Option<String> {
    let start = body.rfind("<!-- zis:reply-to:")?;
    let rest = &body[start + "<!-- zis:reply-to:".len()..];
    let end = rest.find("-->")?;
    let id = rest[..end].trim();
    (!id.is_empty()).then(|| id.to_string())
}

pub fn parse_ts(s: &str) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(s).ok().map(|d| d.timestamp_millis())
}

pub fn local_day(ms: i64) -> String {
    use chrono::TimeZone;
    chrono::Local
        .timestamp_millis_opt(ms)
        .single()
        .map(|d| d.format("%Y-%m-%d").to_string())
        .unwrap_or_else(|| "1970-01-01".into())
}

pub fn is_day_str(day: &str) -> bool {
    zis_query::is_day(day) && parse_day(day).is_some()
}

pub fn parse_day(day: &str) -> Option<chrono::NaiveDate> {
    chrono::NaiveDate::parse_from_str(day, "%Y-%m-%d").ok()
}

pub fn add_days(day: &str, n: i64) -> String {
    parse_day(day)
        .and_then(|d| d.checked_add_signed(chrono::Duration::days(n)))
        .map(|d| d.format("%Y-%m-%d").to_string())
        .unwrap_or_else(|| day.to_string())
}

pub fn day_at_ms(day: &str, minutes: i64) -> Option<i64> {
    use chrono::TimeZone;
    let date = parse_day(day)?;
    let time = date.and_hms_opt(0, 0, 0)? + chrono::Duration::minutes(minutes);
    chrono::Local.from_local_datetime(&time).earliest().map(|t| t.timestamp_millis())
}

pub fn iso_weekday(day: &str) -> Option<i64> {
    use chrono::Datelike;
    parse_day(day).map(|d| i64::from(d.weekday().number_from_monday()))
}

pub fn local_minutes(ms: i64) -> i64 {
    use chrono::{TimeZone, Timelike};
    chrono::Local
        .timestamp_millis_opt(ms)
        .single()
        .map(|d| i64::from(d.hour() * 60 + d.minute()))
        .unwrap_or(0)
}
