use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::path::RelativeVaultPath;
use crate::wikilink::WikilinkIndex;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LinkRewritePreview {
    pub affected_files: Vec<String>,
    pub edits: u32,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LinkRewriteApplyOutput {
    pub affected_files: Vec<String>,
    pub edits: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenameLinkTarget {
    pub path: String,
    pub title: String,
    pub basename: String,
    pub relative_stem: String,
    pub directory_identifier: Option<String>,
}

impl RenameLinkTarget {
    pub fn from_note_path(
        path: &RelativeVaultPath,
        title: &str,
        all_note_paths: &[String],
    ) -> Self {
        let path_str = path.as_str();
        let stem = path_str.trim_end_matches(".md");
        let basename = stem.rsplit('/').next().unwrap_or(stem).to_string();
        Self {
            path: path_str.to_string(),
            title: title.to_string(),
            basename,
            relative_stem: stem.to_string(),
            directory_identifier: directory_identifier_for_path(path_str, all_note_paths),
        }
    }

    pub fn replacement_identifier(&self, link_target: &str, to: &RenameLinkTarget) -> String {
        if let (Some(from_dir), Some(to_dir)) =
            (&self.directory_identifier, &to.directory_identifier)
            && link_target.eq_ignore_ascii_case(from_dir)
        {
            return to_dir.clone();
        }
        if link_target.eq_ignore_ascii_case(&self.title)
            || link_target.eq_ignore_ascii_case(&self.basename)
            || link_target == self.path
            || link_target.eq_ignore_ascii_case(&self.relative_stem)
        {
            return preferred_note_identifier(to);
        }
        preferred_note_identifier(to)
    }
}

pub fn preferred_note_identifier(target: &RenameLinkTarget) -> String {
    target
        .directory_identifier
        .clone()
        .unwrap_or_else(|| target.title.clone())
}

pub fn is_directory_index_path(path: &str) -> bool {
    let stem = path.trim_end_matches(".md");
    let basename = stem.rsplit('/').next().unwrap_or(stem);
    basename.eq_ignore_ascii_case("index") || basename.eq_ignore_ascii_case("readme")
}

pub fn directory_identifier_for_path(path: &str, all_note_paths: &[String]) -> Option<String> {
    if !is_directory_index_path(path) {
        return None;
    }

    let dir_path = path
        .trim_end_matches(".md")
        .rsplit_once('/')
        .map(|(parent, _)| parent.to_string())
        .unwrap_or_default();
    let normalized_dir = dir_path.to_lowercase();

    let mut directory_paths = Vec::new();
    for candidate in all_note_paths {
        if !is_directory_index_path(candidate) {
            continue;
        }
        let candidate_dir = candidate
            .trim_end_matches(".md")
            .rsplit_once('/')
            .map(|(parent, _)| parent.to_lowercase())
            .unwrap_or_default();
        if candidate_dir == normalized_dir {
            return shortest_identifier(&dir_path, &directory_index_dirs(all_note_paths));
        }
        directory_paths.push(candidate_dir);
    }

    let _ = directory_paths;
    shortest_identifier(&dir_path, &directory_index_dirs(all_note_paths))
}

fn directory_index_dirs(all_note_paths: &[String]) -> Vec<String> {
    all_note_paths
        .iter()
        .filter(|path| is_directory_index_path(path))
        .filter_map(|path| {
            path.trim_end_matches(".md")
                .rsplit_once('/')
                .map(|(parent, _)| parent.to_string())
        })
        .collect()
}

pub fn shortest_identifier(for_path: &str, amongst: &[String]) -> Option<String> {
    if for_path.is_empty() {
        return None;
    }
    let needle_tokens: Vec<_> = for_path.split('/').rev().collect();
    let mut haystack: Vec<Vec<&str>> = amongst
        .iter()
        .filter(|value| value.as_str() != for_path)
        .map(|value| value.split('/').rev().collect())
        .collect();

    let mut token_index = 0usize;
    let mut result = needle_tokens.clone();
    while token_index < needle_tokens.len() {
        haystack.retain(|candidate| {
            candidate.len() > token_index && candidate[token_index] == needle_tokens[token_index]
        });
        if haystack.is_empty() {
            result = needle_tokens[..=token_index].to_vec();
            break;
        }
        token_index += 1;
    }

    Some(
        result
            .into_iter()
            .rev()
            .filter(|token| !token.trim().is_empty())
            .collect::<Vec<_>>()
            .join("/"),
    )
}

pub fn note_target_matches(
    target: &str,
    note_path: &RelativeVaultPath,
    note_title: &str,
    directory_identifier: Option<&str>,
) -> bool {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return false;
    }

    let path = note_path.as_str();
    let stem = path.trim_end_matches(".md");
    let basename = stem.rsplit('/').next().unwrap_or(stem);

    trimmed.eq_ignore_ascii_case(note_title)
        || trimmed == path
        || trimmed.eq_ignore_ascii_case(basename)
        || trimmed.eq_ignore_ascii_case(stem)
        || directory_identifier.is_some_and(|id| trimmed.eq_ignore_ascii_case(id))
}

static WIKILINK_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\[\[([^\]|#]*)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]").expect("valid wikilink regex")
});
static MARKDOWN_LINK_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\[(?P<label>[^\]]*)\]\((?P<url>[^)#]+)(?:#(?P<section>[^)]+))?\)")
        .expect("valid markdown link regex")
});
static REFERENCE_DEF_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?m)^\[(?P<label>[^\]]+)\]:\s*(?P<url>[^\s#]+)(?:#[^\s]+)?\s*$")
        .expect("valid reference definition regex")
});

/// A URL with a scheme (`https:`, `mailto:`, `file:`) or a network path (`//host`)
/// names something outside the vault. Its last segment can still look like a
/// note (`https://github.com/o/r/README.md`), so the resolver alone would rewrite
/// it when `README.md` is renamed.
fn is_external_url(url: &str) -> bool {
    if url.starts_with("//") {
        return true;
    }
    let Some((scheme, _)) = url.split_once(':') else {
        return false;
    };
    let mut chars = scheme.chars();
    chars.next().is_some_and(|first| first.is_ascii_alphabetic())
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'))
        // A one-letter "scheme" is a Windows drive (`C:/notes/a.md`), not a URL.
        && scheme.len() > 1
}

pub fn rewrite_note_rename_links(
    markdown: &str,
    from: &RenameLinkTarget,
    to: &RenameLinkTarget,
) -> (String, u32) {
    let mut resolver = WikilinkIndex::from_note_paths(std::slice::from_ref(&from.path));
    resolver.register_aliases(&from.path, std::slice::from_ref(&from.title));
    rewrite_note_rename_links_with_resolver(markdown, from, to, &resolver)
}

/// Rewrite every link outside fenced code blocks and inline code spans.
///
/// A rename must not edit the `[[examples]]` a note quotes in a code sample.
/// The tag rewriter already draws that line
/// (`rewrite_tags_in_markdown`); links have to honour it too, otherwise renaming
/// a note silently rewrites documentation *about* links. Every pattern below is
/// line-bounded, so masking per line cannot lose a match a whole-document pass
/// would have found.
pub fn rewrite_note_rename_links_with_resolver(
    markdown: &str,
    from: &RenameLinkTarget,
    to: &RenameLinkTarget,
    resolver: &WikilinkIndex,
) -> (String, u32) {
    // A `Cell` because the counter is incremented from inside the `Fn` closure
    // the masking hands to each line; `&mut` would not survive that aliasing.
    let edits = std::cell::Cell::new(0u32);
    let wikilink = &*WIKILINK_RE;
    let markdown_link = &*MARKDOWN_LINK_RE;
    let reference_def = &*REFERENCE_DEF_RE;

    let rewrite_segment = |segment: &str| -> String {
        let step_one = wikilink
            .replace_all(segment, |capture: &regex::Captures| {
                let target = capture
                    .get(1)
                    .map(|value| value.as_str().trim())
                    .unwrap_or("");
                let section = capture.get(2).map(|value| value.as_str());
                let alias = capture.get(3).map(|value| value.as_str());

                if !resolver.resolves_to(target, &from.path) {
                    return capture.get(0).unwrap().as_str().to_string();
                }

                edits.set(edits.get() + 1);
                let new_target = from.replacement_identifier(target, to);
                match (section, alias) {
                    (Some(section_value), Some(alias_value)) => {
                        format!("[[{new_target}#{section_value}|{alias_value}]]")
                    }
                    (Some(section_value), None) => format!("[[{new_target}#{section_value}]]"),
                    (None, Some(alias_value)) => format!("[[{new_target}|{alias_value}]]"),
                    (None, None) => format!("[[{new_target}]]"),
                }
            })
            .into_owned();

        let step_two = markdown_link
            .replace_all(&step_one, |capture: &regex::Captures| {
                let label = capture
                    .name("label")
                    .map(|value| value.as_str())
                    .unwrap_or("");
                let url = capture
                    .name("url")
                    .map(|value| value.as_str().trim())
                    .unwrap_or("");
                let section = capture.name("section").map(|value| value.as_str());

                if is_external_url(url) || !resolver.resolves_to(url, &from.path) {
                    return capture.get(0).unwrap().as_str().to_string();
                }

                edits.set(edits.get() + 1);
                let new_url = from.replacement_identifier(url, to);
                match section {
                    Some(section_value) => format!("[{label}]({new_url}#{section_value})"),
                    None => format!("[{label}]({new_url})"),
                }
            })
            .into_owned();

        reference_def
            .replace_all(&step_two, |capture: &regex::Captures| {
                let label = capture
                    .name("label")
                    .map(|value| value.as_str())
                    .unwrap_or("");
                let url = capture
                    .name("url")
                    .map(|value| value.as_str().trim())
                    .unwrap_or("");

                if is_external_url(url) || !resolver.resolves_to(url, &from.path) {
                    return capture.get(0).unwrap().as_str().to_string();
                }

                edits.set(edits.get() + 1);
                format!(
                    "[{label}]: {new_url}",
                    new_url = from.replacement_identifier(url, to)
                )
            })
            .into_owned()
    };

    let updated = rewrite_outside_code(markdown, &rewrite_segment);

    // `get` rather than `into_inner`: the masking closure still borrows the
    // counter, so consuming it here would be a move out of a borrow.
    (updated, edits.get())
}

/// Applies `rewrite` to every part of `markdown` that is neither inside a fenced
/// code block nor inside an inline code span, and returns the document
/// byte-identically everywhere else.
fn rewrite_outside_code(markdown: &str, rewrite: &dyn Fn(&str) -> String) -> String {
    // `split('\n')` rather than `lines()`, for the same reason
    // `split_frontmatter` does: `lines()` drops the trailing newline and blank
    // lines, so rejoining would rewrite the end of every note it touches.
    let lines: Vec<&str> = crate::text::split_lines(markdown).collect();
    let mut fence: Option<(char, usize)> = None;
    let mut rewritten = Vec::with_capacity(lines.len());

    for line in lines {
        let trimmed = line.trim_start();
        if let Some(marker) = trimmed.chars().next().filter(|ch| matches!(ch, '`' | '~')) {
            let run = trimmed.chars().take_while(|ch| *ch == marker).count();
            if run >= 3 {
                match fence {
                    Some((open, open_len)) if open == marker && run >= open_len => fence = None,
                    None => fence = Some((marker, run)),
                    Some(_) => {}
                }
                rewritten.push(line.to_string());
                continue;
            }
        }

        rewritten.push(if fence.is_some() {
            line.to_string()
        } else {
            rewrite_outside_inline_code(line, rewrite)
        });
    }

    rewritten.join("\n")
}

/// The backtick convention the tag rewriter uses: every other backtick opens or
/// closes an inline code span, and the text inside one is never rewritten.
fn rewrite_outside_inline_code(line: &str, rewrite: &dyn Fn(&str) -> String) -> String {
    let mut out = String::with_capacity(line.len());
    let mut rest = line;
    let mut in_code = false;
    while let Some(position) = rest.find('`') {
        let (segment, tail) = rest.split_at(position);
        if in_code {
            out.push_str(segment);
        } else {
            out.push_str(&rewrite(segment));
        }
        out.push('`');
        rest = &tail[1..];
        in_code = !in_code;
    }
    if in_code {
        out.push_str(rest);
    } else {
        out.push_str(&rewrite(rest));
    }
    out
}

/// Return the byte offsets after the opening line, at the closing delimiter
/// and at the body. Preserve the actual delimiter text across edits.
pub(crate) fn frontmatter_bounds(markdown: &str) -> Option<(usize, usize, usize)> {
    use crate::frontmatter_ops::{is_frontmatter_closing_delimiter, is_frontmatter_delimiter};
    let mut lines = markdown.split_inclusive('\n');
    let first = lines.next()?;
    if !is_frontmatter_delimiter(first.trim_end_matches('\n')) {
        return None;
    }
    let mut offset = first.len();
    for line in lines {
        if is_frontmatter_closing_delimiter(line.trim_end_matches('\n')) {
            return Some((first.len(), offset, offset + line.len()));
        }
        offset += line.len();
    }
    None
}

pub(crate) fn split_frontmatter(markdown: &str) -> (Option<String>, String) {
    let Some((start, close, body)) = frontmatter_bounds(markdown) else {
        return (None, markdown.to_owned());
    };
    let yaml = &markdown[start..close];
    let yaml = yaml
        .strip_suffix("\r\n")
        .or_else(|| yaml.strip_suffix('\n'))
        .unwrap_or(yaml);
    (Some(yaml.to_owned()), markdown[body..].to_owned())
}

pub(crate) fn join_frontmatter(original: &str, frontmatter: Option<&str>, body: &str) -> String {
    let bom = original.starts_with('\u{feff}');
    let Some(yaml) = frontmatter else {
        return if bom && frontmatter_bounds(original).is_some() {
            format!("\u{feff}{body}")
        } else {
            body.to_owned()
        };
    };
    let eol = if original
        .split_once('\n')
        .is_some_and(|(first, _)| first.ends_with('\r'))
    {
        "\r\n"
    } else {
        "\n"
    };
    if let Some((start, close, end)) = frontmatter_bounds(original) {
        let previous = &original[start..close];
        let content = if previous.strip_suffix(eol) == Some(yaml)
            || (previous.is_empty() && yaml.is_empty())
        {
            previous.to_owned()
        } else {
            format!("{}{eol}", crate::text::to_lf(yaml).replace('\n', eol))
        };
        return format!(
            "{}{}{}{body}",
            &original[..start],
            content,
            &original[close..end]
        );
    }
    let prefix = if bom { "\u{feff}" } else { "" };
    let body = body.strip_prefix('\u{feff}').unwrap_or(body);
    format!("{prefix}---{eol}{yaml}{eol}---{eol}{body}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rename_leaves_external_urls_with_matching_last_segment_untouched() {
        let paths = vec!["README.md".to_string()];
        let from = RenameLinkTarget::from_note_path(
            &RelativeVaultPath::parse("README.md").unwrap(),
            "README",
            &paths,
        );
        let to = RenameLinkTarget::from_note_path(
            &RelativeVaultPath::parse("Guide.md").unwrap(),
            "Guide",
            &paths,
        );
        let input = "[local](README.md)\n[gh](https://github.com/o/r/README.md)\n[net](//cdn.example/README.md)\n[ref]: https://example.com/README.md\n";
        let (output, edits) = rewrite_note_rename_links(input, &from, &to);
        assert_eq!(edits, 1, "{output}");
        assert!(output.contains("[gh](https://github.com/o/r/README.md)"));
        assert!(output.contains("[net](//cdn.example/README.md)"));
        assert!(output.contains("[ref]: https://example.com/README.md"));
        assert!(!output.contains("[local](README.md)"));
    }

    #[test]
    fn preserves_alias_and_section_on_rename() {
        let paths = vec!["Field Notes.md".into()];
        let from = RenameLinkTarget::from_note_path(
            &RelativeVaultPath::parse("Field Notes.md").unwrap(),
            "Field Notes",
            &paths,
        );
        let to = RenameLinkTarget::from_note_path(
            &RelativeVaultPath::parse("Field Notes Renamed.md").unwrap(),
            "Field Notes Renamed",
            &paths,
        );
        let input = "See [[Field Notes#Methods|alias]] and [[Field Notes]].";
        let (updated, edits) = rewrite_note_rename_links(input, &from, &to);
        assert!(edits >= 2);
        assert!(updated.contains("[[Field Notes Renamed#Methods|alias]]"));
        assert!(updated.contains("[[Field Notes Renamed]]"));
    }

    #[test]
    fn preserves_directory_identifier_on_index_rename() {
        let paths = vec!["projects/index.md".into(), "other/index.md".into()];
        let from = RenameLinkTarget::from_note_path(
            &RelativeVaultPath::parse("projects/index.md").unwrap(),
            "Projects",
            &paths,
        );
        let to = RenameLinkTarget::from_note_path(
            &RelativeVaultPath::parse("archive/index.md").unwrap(),
            "Archive",
            &paths,
        );
        assert_eq!(from.directory_identifier.as_deref(), Some("projects"));

        let input = "Jump to [[projects|Home]] and [[projects#Intro]].";
        let (updated, edits) = rewrite_note_rename_links(input, &from, &to);
        assert!(edits >= 2);
        assert!(updated.contains("[[archive|Home]]"));
        assert!(updated.contains("[[archive#Intro]]"));
    }

    #[test]
    fn rename_leaves_links_inside_code_untouched() {
        let paths = vec!["Field Notes.md".into(), "Field Notes Renamed.md".into()];
        let from = RenameLinkTarget::from_note_path(
            &RelativeVaultPath::parse("Field Notes.md").unwrap(),
            "Field Notes",
            &paths,
        );
        let to = RenameLinkTarget::from_note_path(
            &RelativeVaultPath::parse("Field Notes Renamed.md").unwrap(),
            "Field Notes Renamed",
            &paths,
        );
        let input = "See [[Field Notes]].\n\n```text\nlink syntax: [[Field Notes]]\n```\n\n\
Inline `[[Field Notes]]` stays, and so does [a label](Field Notes.md).\n";

        let (updated, edits) = rewrite_note_rename_links(input, &from, &to);

        assert_eq!(
            edits, 2,
            "only the prose wikilink and the markdown link may be rewritten"
        );
        assert!(updated.contains("See [[Field Notes Renamed]]."));
        assert!(updated.contains("link syntax: [[Field Notes]]"));
        assert!(updated.contains("Inline `[[Field Notes]]` stays"));
        // The rewritten target uses the note's preferred identifier, exactly as
        // outside code; the point here is that the code sample is left alone.
        assert!(updated.contains("[a label](Field Notes Renamed)"));
    }

    #[test]
    fn rewrite_preserves_line_endings_and_blank_lines() {
        let paths = vec!["a.md".into(), "b.md".into()];
        let from = RenameLinkTarget::from_note_path(
            &RelativeVaultPath::parse("a.md").unwrap(),
            "a",
            &paths,
        );
        let to = RenameLinkTarget::from_note_path(
            &RelativeVaultPath::parse("b.md").unwrap(),
            "b",
            &paths,
        );
        let input = "[[a]]\r\n\r\ntrailing\r\n";
        let (updated, _) = rewrite_note_rename_links(input, &from, &to);
        assert_eq!(updated, "[[b]]\r\n\r\ntrailing\r\n");
    }

    #[test]
    fn computes_shortest_directory_identifier() {
        let dirs = vec!["zoo/bar".into(), "zoo/baz".into()];
        assert_eq!(
            shortest_identifier("zoo/bar", &dirs).as_deref(),
            Some("bar")
        );
    }
}
