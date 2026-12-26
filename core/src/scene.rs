//! Release names of films and (non-anime) series: "Title.2019.1080p…",
//! "Title.S02E05…", "Title S01-S03 Complete". Unlike anime names they carry
//! the year or the season, titles are often one common word, and a bare
//! language tag means audio, not subtitles.

use std::sync::LazyLock;

use regex::Regex;

use crate::release::Lang;

macro_rules! re {
    ($name:ident, $pat:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($pat).unwrap());
    };
}

/// Lowercase words separated by one space: accents folded, apostrophes
/// dropped, "&" → "and", any other punctuation is a separator.
fn words(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars().flat_map(char::to_lowercase) {
        let c = match c {
            'á' | 'à' | 'â' | 'ä' | 'ã' | 'å' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'ö' | 'õ' | 'ø' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ñ' => 'n',
            'ç' => 'c',
            // combining marks: "é" written as two characters
            '\'' | '’' | '`' | '\u{300}'..='\u{36f}' => continue,
            '&' => {
                out.push_str(" and ");
                continue;
            }
            c if c.is_alphanumeric() => c,
            _ => ' ',
        };
        out.push(c);
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Seasons and episodes a name says it holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Span {
    pub season: u32,
    pub season_end: u32,
    /// `None` = whole seasons
    pub episodes: Option<(u32, u32)>,
}

impl Span {
    pub fn has(&self, season: u32, episode: u32) -> bool {
        (self.season..=self.season_end).contains(&season) && self.episodes.is_none_or(|(a, b)| (a..=b).contains(&episode))
    }
}

re!(EPISODE, r"\bs(\d{1,2}) ?e(\d{1,4})(?: ?e(\d{1,4}))?\b");
re!(CROSS, r"\b(\d{1,2})x(\d{2,3})\b");
re!(SEASONS, r"\bs(\d{1,2})(?: (?:to )?s(\d{1,2}))?\b");
re!(SEASON_WORD, r"\b(?:seasons?|temporadas?|saisons?|staffel|stagione) (\d{1,2})(?: (?:(?:to|a) )?(\d{1,2})\b)?");
re!(SEASON_AFTER, r"\b(\d{1,2})(?:a|st|nd|rd|th)? (?:season|temporada|saison)\b");
re!(EPISODE_WORD, r"\b(?:episode|episodio|capitulo|cap|ep) ?(\d{1,3})\b");

fn span_of(w: &str) -> Option<Span> {
    let n = |c: &regex::Captures, i: usize| c.get(i).and_then(|m| m.as_str().parse::<u32>().ok());
    if let Some(c) = EPISODE.captures(w) {
        let (s, a) = (n(&c, 1)?, n(&c, 2)?);
        return Some(Span { season: s, season_end: s, episodes: Some((a, n(&c, 3).filter(|b| *b > a).unwrap_or(a))) });
    }
    if let Some(c) = CROSS.captures(w) {
        let (s, a) = (n(&c, 1)?, n(&c, 2)?);
        return Some(Span { season: s, season_end: s, episodes: Some((a, a)) });
    }
    let c = SEASONS.captures(w).or_else(|| SEASON_WORD.captures(w)).or_else(|| SEASON_AFTER.captures(w))?;
    let s = n(&c, 1)?;
    let end = if c.len() > 2 { n(&c, 2).filter(|b| *b > s) } else { None };
    let episodes = if end.is_none() { EPISODE_WORD.captures(w).and_then(|c| n(&c, 1)).map(|e| (e, e)) } else { None };
    Some(Span { season: s, season_end: end.unwrap_or(s), episodes })
}

/// The seasons/episodes named anywhere in `name` (a file or folder name).
pub fn span(name: &str) -> Option<Span> {
    span_of(&words(name))
}

/// What a release of the wanted title says after the title.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Match {
    pub year: Option<u32>,
    pub span: Option<Span>,
    /// "Complete" and no season: the whole series
    pub complete: bool,
}

re!(YEAR, r"^(19\d\d|20\d\d)\b");
re!(COUNTRY, r"^(?:us|uk|au|nz|ca)\b ?");
re!(COMPLETE, r"\b(?:complete|completa|integrale?|full series)\b");
// Words that follow a title in a release name (never part of a longer title)
re!(
    AFTER_TITLE,
    r"^(?:$|(?:19|20)\d\d\b|s\d{1,2}\b|s\d{1,2} ?e\d|\d{1,2}x\d{2,3}\b|\d{3,4}[pi]\b|4k\b|uhd\b|seasons?\b|temporadas?\b|saisons?\b|complete\b|completa\b|the complete\b|full series\b|miniserie|mini series\b|blu ?ray\b|b[dr]rip\b|web\b|web ?dl\b|web ?rip\b|hdtv\b|hdrip\b|dvd|remux\b|proper\b|repack\b|extended\b|unrated\b|remastered\b|directors cut\b|imax\b|multi\b|dual\b|latino\b|castellano\b|spanish\b|english\b|french\b|german\b|italian\b|x26[45]\b|h ?26[45]\b|hevc\b)"
);
re!(LEADING_TAG, r"^\s*(?:\[[^\]]*\]|【[^】]*】|www\.\S+\s*-)\s*");

/// Is this a release of `title`? The name must start with the whole title
/// and go on with something a title never has (a year, a season, a quality
/// tag), so "Lost" does not match "Lost in Space". Names with two titles
/// ("Título / Title S01") match by either.
pub fn match_title(name: &str, title: &str) -> Option<Match> {
    let title = words(title);
    if title.is_empty() {
        return None;
    }
    let name = LEADING_TAG.replace(name, "");
    let mut starts = vec![0];
    starts.extend(name.match_indices(['/', '|', '(', '[']).map(|(i, c)| i + c.len()));
    starts.into_iter().find_map(|i| {
        let w = words(&name[i..]);
        let rest = w.strip_prefix(title.as_str())?;
        if !rest.is_empty() && !rest.starts_with(' ') {
            return None;
        }
        let mut rest = rest.trim_start();
        if let Some(m) = COUNTRY.find(rest) {
            rest = &rest[m.end()..];
        }
        if !AFTER_TITLE.is_match(rest) {
            return None;
        }
        let year = YEAR.captures(rest).and_then(|c| c[1].parse().ok());
        let span = span_of(rest);
        Some(Match { year, span, complete: span.is_none() && COMPLETE.is_match(rest) })
    })
}

struct Rule {
    re: Regex,
    audio: &'static [Lang],
    subs: &'static [Lang],
}

static LANGUAGES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
    use Lang::*;
    let r = |p: &str, audio, subs| Rule { re: Regex::new(&format!(r"\b(?:{p})\b")).unwrap(), audio, subs };
    let sub = r"(?:subs?|subtitulos|subtitulad[ao]|subtitles|subbed)";
    let es = r"(?:espanol|castellano|esp|spa|spanish)";
    vec![
        // subtitles, stated
        r(&format!(r"{sub} (?:en |in )?(?:{es} )?(?:latino|lat)"), &[], &[EsLatam]),
        r(&format!(r"{sub} (?:en |in )?{es}|{es} {sub}|vose"), &[], &[Es]),
        r(&format!(r"{sub} (?:in )?(?:eng|english)|(?:eng|english) {sub}|esubs?"), &[], &[En]),
        r(r"multi ?(?:subs?|subtitles)|multiple subtitles?|msubs?", &[], &[Multi]),
        r(r"vostfr|subfrench", &[], &[Fr]),
        r(r"legendado", &[], &[PtBr]),
        // a bare language is the audio
        r(&format!(r"(?:{es} )?(?:latino|latin american|lat)"), &[EsLatam], &[]),
        r(&format!(r"{es}(?: {es})?"), &[Es], &[]),
        r(r"english|eng", &[En], &[]),
        r(r"french|truefrench|vff|vf2|vfq|francais", &[Fr], &[]),
        r(r"german|deutsch|ger", &[De], &[]),
        r(r"italian|italiano|ita", &[It], &[]),
        r(r"dublado|pt br|ptbr|portugues|portuguese", &[PtBr], &[]),
        r(r"japanese|jpn|jap", &[Ja], &[]),
    ]
});

/// Flags addons put in stream titles: the audio.
const FLAGS: &[(&str, Lang)] = &[
    ("🇪🇸", Lang::Es),
    ("🇲🇽", Lang::EsLatam),
    ("🇬🇧", Lang::En),
    ("🇺🇸", Lang::En),
    ("🇧🇷", Lang::PtBr),
    ("🇵🇹", Lang::PtBr),
    ("🇫🇷", Lang::Fr),
    ("🇩🇪", Lang::De),
    ("🇮🇹", Lang::It),
    ("🇯🇵", Lang::Ja),
];

re!(TAGS_START, r"\b(?:(?:19|20)\d\d|s\d{1,2}(?: ?e\d{1,4})?|\d{1,2}x\d{2,3}|season|temporada|\d{3,4}[pi]|4k)\b");

/// Audio and subtitle languages a name states (nothing stated: empty). Only
/// what follows the title counts: "The Italian Job 1969" is not in Italian.
pub fn languages(name: &str) -> (Vec<Lang>, Vec<Lang>) {
    let w = words(name);
    let mut rest = TAGS_START.find(&w).map_or(w.as_str(), |m| &w[m.start()..]).to_string();
    let (mut audio, mut subs) = (Vec::new(), Vec::new());
    for rule in LANGUAGES.iter() {
        if rule.re.is_match(&rest) {
            audio.extend(rule.audio.iter().filter(|l| !audio.contains(*l)).copied().collect::<Vec<_>>());
            subs.extend(rule.subs.iter().filter(|l| !subs.contains(*l)).copied().collect::<Vec<_>>());
            // "|" is not a word: phrases do not join across what was removed
            rest = rule.re.replace_all(&rest, "|").into_owned();
        }
    }
    for (flag, lang) in FLAGS {
        if name.contains(flag) && !audio.contains(lang) {
            audio.push(*lang);
        }
    }
    (audio, subs)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ep(s: u32, e: u32) -> Option<Span> {
        Some(Span { season: s, season_end: s, episodes: Some((e, e)) })
    }
    fn pack(s: u32, end: u32) -> Option<Span> {
        Some(Span { season: s, season_end: end, episodes: None })
    }

    #[test]
    fn seasons_and_episodes() {
        assert_eq!(span("Some.Show.S02E05.1080p.WEB-DL.DDP5.1.H.264-GRP"), ep(2, 5));
        assert_eq!(span("Some Show 2x05 HDTV"), ep(2, 5));
        assert_eq!(span("Some Show Temporada 2 Capitulo 5"), ep(2, 5));
        assert_eq!(span("Some.Show.S02E05E06.720p").unwrap().episodes, Some((5, 6)));
        assert_eq!(span("Some.Show.S01-S05.1080p"), pack(1, 5));
        assert_eq!(span("Some Show Season 1-3 Complete"), pack(1, 3));
        assert_eq!(span("Some.Show.S03.2160p.WEB"), pack(3, 3));
        assert_eq!(span("Some Show Season 2 10bit 1080p"), pack(2, 2));
        assert_eq!(span("Some.Film.2019.1920x1080.x264"), None, "a picture size is not an episode");
        assert!(pack(1, 3).unwrap().has(2, 9) && !pack(1, 3).unwrap().has(4, 1));
    }

    #[test]
    fn whole_titles_only() {
        assert!(match_title("Lost.S01E02.720p", "Lost").is_some());
        assert!(match_title("Lost.in.Space.S01E02.720p", "Lost").is_none());
        assert!(match_title("Up.2009.1080p.BluRay", "Up").is_some(), "short titles work");
        assert!(match_title("Upgrade.2018.1080p", "Up").is_none());
        assert_eq!(match_title("Blade.Runner.2049.2017.1080p", "Blade Runner 2049").unwrap().year, Some(2017));
        assert_eq!(match_title("Blade.Runner.2049.2017.1080p", "Blade Runner").unwrap().year, Some(2049), "told apart by year");
        assert_eq!(match_title("1917 (2019) [1080p]", "1917").unwrap().year, Some(2019));
        assert!(match_title("Greys.Anatomy.S01E01", "Grey's Anatomy").is_some());
        assert!(match_title("Pokemon.2019.1080p", "Pokémon").is_some());
        assert!(match_title("The.Office.US.S02E01", "The Office").is_some());
        assert!(match_title("[site] Juego de Tronos / Game of Thrones S01E01", "Game of Thrones").is_some());
        assert!(match_title("Some Show The Complete Series 1080p", "Some Show").unwrap().complete);
        assert!(match_title("Some.Show.2010.S01E02", "Some Show").unwrap().span.unwrap().has(1, 2));
    }

    #[test]
    fn bare_languages_are_audio() {
        use Lang::*;
        assert_eq!(languages("Film.2020.1080p.Castellano.BluRay"), (vec![Es], vec![]));
        assert_eq!(languages("Film 2020 1080p Español Latino"), (vec![EsLatam], vec![]));
        assert_eq!(languages("Show.S01E01.1080p.VOSE"), (vec![], vec![Es]));
        assert_eq!(languages("Film 2020 [Sub Español] English"), (vec![En], vec![Es]));
        assert_eq!(languages("The.Italian.Job.1969.1080p"), (vec![], vec![]), "the title does not count");
        assert_eq!(languages("Film.2020.1080p.WEB"), (vec![], vec![]), "unknown stays unknown");
        assert_eq!(languages("Film 2020\n👤 5 🇪🇸 / 🇬🇧").0, vec![Es, En]);
    }
}
