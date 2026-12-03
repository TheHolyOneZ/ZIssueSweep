use zis_model::{ChecksState, ItemKind, StateFilter, StateReason, TokenKind};

use crate::*;

#[test]
fn parses_lists_negation_and_text() {
    let q = parse(r#"repo:zbot,cogs -label:wontfix label:"good first issue" crash on boot"#).query;
    assert_eq!(q.repos.include, vec!["zbot", "cogs"]);
    assert_eq!(q.labels.exclude, vec!["wontfix"]);
    assert_eq!(q.labels.include, vec!["good first issue"]);
    assert_eq!(q.text.as_deref(), Some("crash on boot"));
}

#[test]
fn state_aliases_and_merged() {
    assert_eq!(parse("is:any").query.state, Some(StateFilter::All));
    let merged = parse("is:merged").query;
    assert_eq!(merged.state, Some(StateFilter::Closed));
    assert!(merged.merged);
    assert_eq!(merged.kind, Some(ItemKind::Pr));
}

#[test]
fn negated_is_flags() {
    let q = parse("-is:unread is:needs-reply -is:draft").query;
    assert!(!q.unread);
    assert!(q.needs_reply);
    assert_eq!(q.draft, Some(false));
}

#[test]
fn ranges_convert_units() {
    let q = parse("updated:<7d created:>2w closed:<1m comments:>5 reactions:>=2").query;
    assert_eq!(q.ranges.len(), 5);
    assert_eq!(q.ranges[0], Range { field: RangeField::Updated, op: RangeOp::Lt, value: 7 });
    assert_eq!(q.ranges[1].value, 14);
    assert_eq!(q.ranges[2].value, 30);
    assert_eq!(q.ranges[3], Range { field: RangeField::Comments, op: RangeOp::Gt, value: 5 });
    assert_eq!(q.ranges[4].value, 2);
    assert!(parse_range(RangeField::Comments, ">5d").is_none());
}

#[test]
fn numbers_and_reasons() {
    let q = parse("#123 reason:not-planned,duplicate").query;
    assert_eq!(q.numbers, vec![123]);
    assert_eq!(q.reasons, vec![StateReason::NotPlanned, StateReason::Duplicate]);
    assert!(q.text.is_none());
}

#[test]
fn pr_filters_imply_kind() {
    let q = parse("review:requested checks:failing").query;
    assert_eq!(q.kind, Some(ItemKind::Pr));
    assert_eq!(q.review, vec![ReviewFilter::Requested]);
    assert_eq!(q.checks, Some(ChecksState::Failure));
}

#[test]
fn unknown_keys_become_text_with_a_warning() {
    let parsed = parse("foo:bar http://example.com");
    assert_eq!(parsed.query.text.as_deref(), Some("foo:bar http://example.com"));
    assert_eq!(parsed.errors.len(), 1);
}

#[test]
fn invalid_values_are_reported() {
    let parsed = parse("is:sleepy updated:soon sort:random");
    assert_eq!(parsed.errors.len(), 3);
}

#[test]
fn token_offsets_are_utf16() {
    let t = tokens("ünï label:bug");
    assert_eq!(t[0].start, 0);
    assert_eq!(t[0].end, 3);
    assert_eq!(t[1].start, 4);
    assert_eq!(t[1].kind, TokenKind::Qualifier);
}

#[derive(serde::Deserialize)]
struct Vector {
    input: String,
    tokens: Vec<VectorToken>,
}

#[derive(serde::Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct VectorToken {
    kind: String,
    key: Option<String>,
    value: String,
    negated: bool,
    start: i32,
    end: i32,
    valid: bool,
}

#[test]
fn shared_vectors_match() {
    let raw = include_str!("../query-vectors.json");
    let vectors: Vec<Vector> = serde_json::from_str(raw).expect("vectors parse");
    for v in vectors {
        let got: Vec<VectorToken> = tokens(&v.input)
            .into_iter()
            .map(|t| VectorToken {
                kind: match t.kind {
                    TokenKind::Qualifier => "qualifier".into(),
                    TokenKind::Text => "text".into(),
                    TokenKind::Number => "number".into(),
                },
                key: t.key,
                value: t.value,
                negated: t.negated,
                start: t.start,
                end: t.end,
                valid: t.valid,
            })
            .collect();
        assert_eq!(got, v.tokens, "input: {}", v.input);
    }
}
