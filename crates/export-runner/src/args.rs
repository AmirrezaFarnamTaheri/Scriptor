use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::ExportError;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ExportFormat {
    Html,
    Pdf,
    Docx,
    Latex,
    Epub,
}

impl ExportFormat {
    pub fn parse(raw: &str) -> Result<Self, ExportError> {
        match raw.to_ascii_lowercase().as_str() {
            "html" => Ok(Self::Html),
            "pdf" => Ok(Self::Pdf),
            "docx" => Ok(Self::Docx),
            "latex" | "tex" => Ok(Self::Latex),
            "epub" => Ok(Self::Epub),
            other => Err(ExportError::UnsupportedFormat(other.to_string())),
        }
    }

    pub fn extension(self) -> &'static str {
        match self {
            Self::Html => "html",
            Self::Pdf => "pdf",
            Self::Docx => "docx",
            Self::Latex => "tex",
            Self::Epub => "epub",
        }
    }
}

pub fn build_pandoc_args(
    format: ExportFormat,
    source_path: &Path,
    output_path: &Path,
    title: Option<&str>,
    extra_args: &[String],
) -> Result<Vec<String>, ExportError> {
    let mut args = vec![
        source_path.display().to_string(),
        "-o".into(),
        output_path.display().to_string(),
        "--standalone".into(),
        // Pandoc's own sandbox confines reader/writer file and URL access. This
        // is enforced by Scriptor rather than delegated to user profiles so
        // ordinary exports cannot silently read arbitrary files or fetch URLs.
        "--sandbox".into(),
    ];

    if let Some(title) = title {
        let sanitized: String = title
            .chars()
            .filter(|&c| c != '\n' && c != '\r' && c != '\0')
            .map(|c| if c.is_control() || c == ':' { ' ' } else { c })
            .collect();
        args.push("--metadata".into());
        args.push(format!("title={sanitized}"));
    }

    match format {
        ExportFormat::Html => {
            args.push("-t".into());
            args.push("html5".into());
        }
        ExportFormat::Pdf => {
            args.push("-t".into());
            if extra_args.iter().any(|arg| arg == "--pdf-engine=typst") {
                args.push("typst".into());
                // Older Pandoc templates emit an empty list that modern Typst
                // rejects. Use a bundled font only when the profile has none.
                let has_font = extra_args.iter().any(|arg| {
                    let pair = arg
                        .strip_prefix("--metadata=")
                        .or_else(|| arg.strip_prefix("--variable="))
                        .unwrap_or(arg);
                    pair.split_once(['=', ':'])
                        .is_some_and(|(key, _)| key.trim().eq_ignore_ascii_case("mainfont"))
                });
                if !has_font {
                    args.push("--variable=mainfont=Libertinus Serif".into());
                }
            } else {
                args.push("pdf".into());
            }
        }
        ExportFormat::Docx => {
            args.push("-t".into());
            args.push("docx".into());
        }
        ExportFormat::Latex => {
            args.push("-t".into());
            args.push("latex".into());
        }
        ExportFormat::Epub => {
            args.push("-t".into());
            args.push("epub".into());
        }
    }

    append_extra_args(&mut args, extra_args)?;
    Ok(args)
}

pub fn append_extra_args(args: &mut Vec<String>, extra_args: &[String]) -> Result<(), ExportError> {
    crate::allowlist::validate_extra_args(extra_args)?;
    for arg in extra_args {
        args.push(arg.clone());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::allowlist::validate_extra_args;
    use std::path::PathBuf;

    #[test]
    fn typst_has_a_default_font_without_overriding_profile_choices() {
        let build = |args: &[String]| {
            build_pandoc_args(
                ExportFormat::Pdf,
                Path::new("a.md"),
                Path::new("a.pdf"),
                None,
                args,
            )
            .unwrap()
        };
        let fallback = "--variable=mainfont=Libertinus Serif".to_string();
        let engine = "--pdf-engine=typst".to_string();
        assert!(build(std::slice::from_ref(&engine)).contains(&fallback));
        assert!(
            !build(&[engine, "--variable".into(), "mainfont=Arial".into()]).contains(&fallback)
        );
        assert!(!build(&[]).contains(&fallback));
    }

    #[test]
    fn rejects_shell_injection_in_paths() {
        let args = build_pandoc_args(
            ExportFormat::Html,
            Path::new("note.md"),
            Path::new("out.html"),
            Some("safe title"),
            &[],
        )
        .expect("args");
        assert!(
            !args
                .iter()
                .any(|arg| arg.contains('&') || arg.contains('|'))
        );
        assert!(args.contains(&"-o".to_string()));
        assert!(args.contains(&"--sandbox".to_string()));
        assert!(args.contains(&PathBuf::from("out.html").display().to_string()));
    }

    #[test]
    fn rejects_shell_injection_in_extra_args() {
        let error = append_extra_args(&mut vec![], &["--foo;rm".into()]).unwrap_err();
        assert!(error.to_string().contains("disallowed"));
    }

    #[test]
    fn rejects_disallowed_output_flag() {
        let error = validate_extra_args(&["--output=/tmp/x".into()]).unwrap_err();
        assert!(error.to_string().contains("disallowed"));
    }
}
