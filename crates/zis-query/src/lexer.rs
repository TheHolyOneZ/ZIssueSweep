use zis_model::{QueryToken, TokenKind};

pub const KEYS: &[&str] = &[
    "is",
    "type",
    "repo",
    "owner",
    "label",
    "assignee",
    "author",
    "involves",
    "no",
    "reason",
    "milestone",
    "review",
    "checks",
    "updated",
    "created",
    "closed",
    "comments",
    "reactions",
    "sort",
    "planned",
    "has",
];

pub fn is_key(key: &str) -> bool {
    KEYS.contains(&key)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lexeme {
    pub key: Option<String>,
    pub value: String,
    pub negated: bool,
    pub start: usize,
    pub end: usize,
}

pub fn lex(input: &str) -> Vec<Lexeme> {
    let bytes = input.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_whitespace() {
            i += 1;
            continue;
        }
        let start = i;
        if let Some((lexeme, next)) = qualifier(input, i) {
            out.push(lexeme);
            i = next;
            continue;
        }
        if bytes[i] == b'"' {
            let (value, next) = quoted(input, i);
            out.push(Lexeme { key: None, value, negated: false, start, end: next });
            i = next;
            continue;
        }
        let mut j = i;
        while j < bytes.len() && !bytes[j].is_ascii_whitespace() {
            j += 1;
        }
        out.push(Lexeme { key: None, value: input[i..j].to_string(), negated: false, start, end: j });
        i = j;
    }
    out
}

fn qualifier(input: &str, start: usize) -> Option<(Lexeme, usize)> {
    let bytes = input.as_bytes();
    let mut i = start;
    let negated = bytes.get(i) == Some(&b'-');
    if negated {
        i += 1;
    }
    let key_start = i;
    while i < bytes.len() && bytes[i].is_ascii_alphabetic() {
        i += 1;
    }
    if i == key_start || bytes.get(i) != Some(&b':') {
        return None;
    }
    let key = input[key_start..i].to_ascii_lowercase();
    i += 1;
    let (value, end) = if bytes.get(i) == Some(&b'"') {
        quoted(input, i)
    } else {
        let mut j = i;
        while j < bytes.len() && !bytes[j].is_ascii_whitespace() {
            j += 1;
        }
        (input[i..j].to_string(), j)
    };
    if is_key(&key) {
        Some((Lexeme { key: Some(key), value, negated, start, end }, end))
    } else {
        Some((Lexeme { key: None, value: input[start..end].to_string(), negated: false, start, end }, end))
    }
}

fn quoted(input: &str, start: usize) -> (String, usize) {
    let rest = &input[start + 1..];
    match rest.find('"') {
        Some(close) => (rest[..close].to_string(), start + 1 + close + 1),
        None => (rest.to_string(), input.len()),
    }
}

fn utf16_offset(input: &str, byte: usize) -> i32 {
    input[..byte].encode_utf16().count() as i32
}

pub fn tokens(input: &str) -> Vec<QueryToken> {
    lex(input)
        .into_iter()
        .map(|l| {
            let kind = match &l.key {
                Some(_) => TokenKind::Qualifier,
                None if is_number_ref(&l.value) => TokenKind::Number,
                None => TokenKind::Text,
            };
            let valid = match &l.key {
                Some(key) => crate::parser::validate(key, &l.value).is_ok(),
                None => !looks_like_unknown_qualifier(&l.value),
            };
            QueryToken {
                kind,
                negated: l.negated,
                key: l.key,
                value: l.value,
                start: utf16_offset(input, l.start),
                end: utf16_offset(input, l.end),
                valid,
            }
        })
        .collect()
}

pub fn is_number_ref(value: &str) -> bool {
    let digits = value.strip_prefix('#').unwrap_or("");
    !digits.is_empty() && digits.len() <= 9 && digits.bytes().all(|b| b.is_ascii_digit())
}

pub fn looks_like_unknown_qualifier(value: &str) -> bool {
    let v = value.strip_prefix('-').unwrap_or(value);
    match v.split_once(':') {
        Some((key, rest)) => {
            !key.is_empty()
                && !rest.starts_with("//")
                && key.bytes().all(|b| b.is_ascii_alphabetic())
                && !is_key(&key.to_ascii_lowercase())
        }
        None => false,
    }
}
