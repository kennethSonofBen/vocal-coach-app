//! Validates backlog.csv.
//!
//! Usage: `cargo run -q -p check-backlog -- [path/to/backlog.csv]`
//! No dependencies. Exits 1 and lists every problem if the backlog is invalid.

use std::collections::HashMap;
use std::path::Path;
use std::process::ExitCode;

const HEADER: [&str; 7] = [
    "id", "title", "status", "priority", "owner", "spec", "notes",
];
const STATUSES: [&str; 7] = [
    "idea",
    "refined",
    "ready",
    "in-progress",
    "review",
    "done",
    "blocked",
];
const NEEDS_SPEC: [&str; 5] = ["refined", "ready", "in-progress", "review", "done"];
const PRIORITIES: [&str; 3] = ["P1", "P2", "P3"];

/// Parses one CSV line, supporting `"quoted, fields"` and `""` escapes.
/// Returns `None` for an unterminated quote (cells may not span lines).
fn parse_line(line: &str) -> Option<Vec<String>> {
    let mut cells = Vec::new();
    let mut cell = String::new();
    let mut quoted = false;
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        match (quoted, ch) {
            (true, '"') if chars.peek() == Some(&'"') => {
                cell.push('"');
                chars.next();
            }
            (true, '"') => quoted = false,
            (false, '"') => quoted = true,
            (false, ',') => cells.push(std::mem::take(&mut cell)),
            _ => cell.push(ch),
        }
    }
    if quoted {
        return None;
    }
    cells.push(cell);
    Some(cells)
}

fn valid_id(id: &str) -> bool {
    id.strip_prefix("VC-")
        .is_some_and(|n| n.len() >= 3 && n.chars().all(|c| c.is_ascii_digit()))
}

/// Checks backlog text. `spec_exists` says whether a spec path exists.
/// Returns the number of items, or the list of problems.
fn check(text: &str, spec_exists: impl Fn(&str) -> bool) -> Result<usize, Vec<String>> {
    let text = text.replace("\r\n", "\n");
    let mut lines = text.split('\n');
    let mut errors = Vec::new();

    let header = lines.next().and_then(parse_line);
    if header
        .as_deref()
        .map(|h| h.iter().map(String::as_str).eq(HEADER))
        != Some(true)
    {
        errors.push(format!("line 1: header must be \"{}\"", HEADER.join(",")));
    }

    let mut seen: HashMap<String, usize> = HashMap::new();
    let mut count = 0;
    for (i, line) in lines.enumerate() {
        let n = i + 2;
        if line.trim().is_empty() {
            continue;
        }
        let Some(cells) = parse_line(line) else {
            errors.push(format!(
                "line {n}: unterminated quote (keep each item on one line)"
            ));
            continue;
        };
        if cells.len() != HEADER.len() {
            errors.push(format!(
                "line {n}: expected {} columns, found {}",
                HEADER.len(),
                cells.len()
            ));
            continue;
        }
        count += 1;
        let [id, title, status, priority, _owner, spec, notes] =
            [0, 1, 2, 3, 4, 5, 6].map(|j| cells[j].trim());

        if !valid_id(id) {
            errors.push(format!("line {n}: id \"{id}\" must look like VC-001"));
        } else if let Some(first) = seen.get(id) {
            errors.push(format!(
                "line {n}: duplicate id {id} (first on line {first})"
            ));
        } else {
            seen.insert(id.to_string(), n);
        }
        if title.is_empty() {
            errors.push(format!("line {n}: {id} has no title"));
        }
        if !STATUSES.contains(&status) {
            errors.push(format!(
                "line {n}: {id} status \"{status}\" must be one of {}",
                STATUSES.join(", ")
            ));
        }
        if !PRIORITIES.contains(&priority) {
            errors.push(format!(
                "line {n}: {id} priority \"{priority}\" must be one of {}",
                PRIORITIES.join(", ")
            ));
        }
        if NEEDS_SPEC.contains(&status) {
            if spec.is_empty() {
                errors.push(format!("line {n}: {id} is {status} but has no spec"));
            } else if !spec_exists(spec) {
                errors.push(format!("line {n}: {id} spec file not found: {spec}"));
            }
        }
        if status == "blocked" && notes.is_empty() {
            errors.push(format!("line {n}: {id} is blocked but notes don't say why"));
        }
    }

    if errors.is_empty() {
        Ok(count)
    } else {
        Err(errors)
    }
}

fn main() -> ExitCode {
    let path = std::env::args()
        .nth(1)
        .unwrap_or_else(|| "backlog.csv".into());
    let path = Path::new(&path);
    let text = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) => {
            eprintln!("Can't read backlog {}: {e}", path.display());
            return ExitCode::FAILURE;
        }
    };
    let root = path.parent().unwrap_or(Path::new("."));
    match check(&text, |spec| root.join(spec).exists()) {
        Ok(count) => {
            println!("backlog.csv OK ({count} items)");
            ExitCode::SUCCESS
        }
        Err(errors) => {
            eprintln!("backlog.csv has {} problem(s):", errors.len());
            for e in errors {
                eprintln!("  - {e}");
            }
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEAD: &str = "id,title,status,priority,owner,spec,notes\n";

    fn run(rows: &str) -> Result<usize, Vec<String>> {
        check(&format!("{HEAD}{rows}"), |spec| {
            spec == "docs/specs/VC-001.md"
        })
    }

    #[test]
    fn accepts_valid_backlog() {
        assert_eq!(
            run("VC-001,A,idea,P1,,,\nVC-002,\"B, quoted\",idea,P2,,,\n"),
            Ok(2)
        );
    }

    #[test]
    fn parses_quotes_and_escapes() {
        assert_eq!(
            parse_line(r#"a,"b, c","say ""hi""""#).unwrap(),
            ["a", "b, c", r#"say "hi""#]
        );
        assert_eq!(parse_line("\"open"), None);
    }

    #[test]
    fn rejects_bad_header() {
        assert!(check("id,title\n", |_| true).is_err());
    }

    #[test]
    fn rejects_duplicate_id_and_bad_values() {
        let errs = run("VC-001,A,idea,P1,,,\nVC-001,B,wip,P9,,,\nX-1,C,idea,P1,,,\n").unwrap_err();
        assert_eq!(errs.len(), 4, "{errs:?}");
    }

    #[test]
    fn requires_existing_spec_from_refined_on() {
        assert_eq!(run("VC-001,A,refined,P1,,docs/specs/VC-001.md,\n"), Ok(1));
        assert!(run("VC-002,B,ready,P1,,,\n").is_err());
        assert!(run("VC-002,B,done,P1,,docs/specs/VC-002.md,\n").is_err());
    }

    #[test]
    fn blocked_needs_a_reason() {
        assert!(run("VC-001,A,blocked,P1,,,\n").is_err());
        assert_eq!(run("VC-001,A,blocked,P1,,,waiting on decision\n"), Ok(1));
    }

    #[test]
    fn rejects_wrong_column_count() {
        assert!(run("VC-001,A,idea\n").is_err());
    }
}
