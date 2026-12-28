use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::error::VaultError;
use crate::link_rewrite::{join_frontmatter, split_frontmatter};
use crate::{RelativeVaultPath, VaultRoot, read_note, save_note};

/// Source files and bibliography entries can be indexed without being YAML notes.
pub fn is_markdown_note_path(path: &str) -> bool {
    std::path::Path::new(path)
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
}

pub fn is_frontmatter_delimiter(line: &str) -> bool {
    line.strip_prefix('\u{feff}')
        .unwrap_or(line)
        .trim_end_matches([' ', '\t', '\r'])
        == "---"
}

pub fn is_frontmatter_closing_delimiter(line: &str) -> bool {
    matches!(line.trim_end_matches([' ', '\t', '\r']), "---" | "...")
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FrontmatterFieldOutput {
    pub path: String,
    pub field: String,
    pub value: Option<String>,
    pub markdown: String,
}

/// Applies a single-line YAML cell while preserving the loaded revision and body.
pub fn write_frontmatter_field(
    vault_id: &str,
    root: &VaultRoot,
    path: &RelativeVaultPath,
    field: &str,
    value: &str,
    expected_content_hash: Option<&str>,
) -> Result<FrontmatterFieldOutput, VaultError> {
    if !is_markdown_note_path(path.as_str()) {
        return Err(VaultError::InvalidConfig {
            message: "Properties require a Markdown note".into(),
        });
    }
    let document = read_note(vault_id, root, path)?;
    let markdown = set_frontmatter_field(&document.markdown, field, value)?;
    save_note(
        vault_id,
        root,
        path,
        &markdown,
        Some(expected_content_hash.unwrap_or(&document.metadata.content_hash)),
    )?;
    Ok(FrontmatterFieldOutput {
        path: path.to_string(),
        field: field.into(),
        value: Some(value.into()),
        markdown,
    })
}

pub fn get_frontmatter_field(markdown: &str, field: &str) -> Option<String> {
    let (Some(fm), _) = split_frontmatter(markdown) else {
        return None;
    };
    parse_field(&fm, field)
}

pub fn set_frontmatter_field(
    markdown: &str,
    field: &str,
    value: &str,
) -> Result<String, VaultError> {
    if field.is_empty()
        || field.len() > 128
        || !field
            .chars()
            .all(|ch| ch.is_alphanumeric() || matches!(ch, '_' | '-'))
        || value.len() > 65_536
        || value.chars().any(|ch| ch.is_control())
    {
        return Err(VaultError::InvalidConfig {
            message: "Frontmatter cells require a bounded key and single-line value".into(),
        });
    }
    let (frontmatter, body) = split_frontmatter(markdown);
    if frontmatter.is_none()
        && markdown
            .lines()
            .next()
            .is_some_and(is_frontmatter_delimiter)
    {
        return Err(VaultError::InvalidConfig {
            message: "Close the frontmatter delimiter before editing cells".into(),
        });
    }
    let mut lines: Vec<String> = frontmatter
        .as_deref()
        .map(|fm| fm.lines().map(str::to_string).collect())
        .unwrap_or_default();

    let key_pattern = format!(r"^{}:", regex::escape(field));
    let key_re = Regex::new(&key_pattern).expect("valid field regex");
    // Preserve unfamiliar YAML key syntax in the source editor. A line-based
    // cell editor cannot safely distinguish escaped keys, aliases or explicit
    // mappings from the target field without a full YAML parser.
    if lines.iter().any(|line| {
        line.trim_start()
            .starts_with(['\'', '"', '?', '&', '*', '{', '['])
            || line
                .split_once(':')
                .is_some_and(|(key, _)| key.trim() == field && !key_re.is_match(line))
    }) {
        return Err(VaultError::InvalidConfig {
            message: "Edit quoted, noncanonical or complex YAML keys in the note source".into(),
        });
    }
    let matches: Vec<usize> = lines
        .iter()
        .enumerate()
        .filter_map(|(index, line)| key_re.is_match(line).then_some(index))
        .collect();
    if matches.len() > 1
        || matches.first().is_some_and(|index| {
            let value = lines[*index]
                .split_once(':')
                .map_or("", |(_, value)| value.trim());
            value.starts_with(['|', '>', '[', '{', '&', '*', '!'])
                || lines.get(*index + 1).is_some_and(|line| {
                    !line.trim().is_empty() && (line.starts_with(' ') || line.starts_with('\t'))
                })
        })
    {
        return Err(VaultError::InvalidConfig {
            message: "Edit duplicate or structured frontmatter fields in the note source".into(),
        });
    }
    let mut replaced = false;
    for line in lines.iter_mut() {
        if key_re.is_match(line) {
            *line = format!("{field}: {value}");
            replaced = true;
            break;
        }
    }
    if !replaced {
        lines.push(format!("{field}: {value}"));
    }

    let joined = Some(lines.join("\n"));
    Ok(join_frontmatter(markdown, joined.as_deref(), &body))
}

pub fn delete_frontmatter_field(markdown: &str, field: &str) -> Result<String, VaultError> {
    let (frontmatter, body) = split_frontmatter(markdown);
    let Some(fm) = frontmatter else {
        return Ok(markdown.to_string());
    };
    if parse_field(&fm, field).is_none() {
        return Ok(markdown.to_owned());
    }
    // Deletion must reject every ambiguous or multiline cell rejected by editing.
    set_frontmatter_field(markdown, field, "")?;
    let key_pattern = format!(r"^{}:", regex::escape(field));
    let key_re = Regex::new(&key_pattern).expect("valid field regex");
    let lines: Vec<String> = fm
        .lines()
        .filter(|line| !key_re.is_match(line))
        .map(str::to_string)
        .collect();
    let joined = if lines.is_empty() {
        None
    } else {
        Some(lines.join("\n"))
    };
    Ok(join_frontmatter(markdown, joined.as_deref(), &body))
}

pub(crate) fn parse_field(frontmatter: &str, field: &str) -> Option<String> {
    frontmatter.lines().find_map(|line| {
        let (key, value) = line.split_once(':')?;
        (key == field).then(|| value.trim().trim_matches('"').to_string())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn property_writes_leave_non_note_sources_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let session = crate::open_vault(dir.path()).unwrap();
        for name in [
            "refs.bib",
            "refs.BIB",
            "main.tex",
            "chapter.md.bak",
            "source",
        ] {
            let path = RelativeVaultPath::parse(name).unwrap();
            let file = dir.path().join(name);
            std::fs::write(&file, "original source").unwrap();
            let result = write_frontmatter_field(
                &session.descriptor.id,
                &session.root,
                &path,
                "status",
                "done",
                None,
            );
            assert!(result.is_err(), "{name}");
            assert_eq!(std::fs::read_to_string(file).unwrap(), "original source");
        }
    }

    #[test]
    fn edits_preserve_bom_delimiters_and_body() {
        let source = "\u{feff}--- \r\nstatus: old\r\n...\t\r\nBody\nMixed\r\n";
        assert_eq!(
            set_frontmatter_field(source, "status", "new").unwrap(),
            source.replace("old", "new")
        );
        assert_eq!(delete_frontmatter_field(source, "absent").unwrap(), source);
        assert!(delete_frontmatter_field("---\nstatus: |\n  draft\n---\n", "status").is_err());
    }

    #[test]
    fn sets_and_reads_frontmatter_field() {
        let source = "# Title\n";
        let updated = set_frontmatter_field(source, "status", "draft").unwrap();
        assert_eq!(
            get_frontmatter_field(&updated, "status"),
            Some("draft".into())
        );
    }

    #[test]
    fn rejects_editing_structured_or_ambiguous_cells() {
        for source in [
            "---\nstatus: |\n  draft\n---\nBody\n",
            "---\nstatus:\n  nested: draft\n---\nBody\n",
            "---\nstatus: draft\nstatus: approved\n---\nBody\n",
            "---\nstatus: draft\nBody without closing delimiter\n",
            "---\n\"status\": draft\n---\nBody\n",
            "---\n'status': draft\n---\nBody\n",
            "---\nstatus : draft\n---\nBody\n",
        ] {
            assert!(set_frontmatter_field(source, "status", "ready").is_err());
        }
    }
}
