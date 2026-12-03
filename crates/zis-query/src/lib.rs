mod lexer;
mod parser;

pub use lexer::{KEYS, is_key, is_number_ref, lex, tokens};
pub use parser::{
    ListFilter, Parsed, PlannedFilter, Query, Range, RangeField, RangeOp, ReviewFilter, SortKey, is_day,
    parse, parse_planned, parse_range, parse_sort, validate,
};

pub fn check(input: &str) -> zis_model::QueryCheck {
    let parsed = parse(input);
    zis_model::QueryCheck { tokens: tokens(input), errors: parsed.errors }
}

#[cfg(test)]
mod tests;
