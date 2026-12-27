//! Clips: the mpv command line that turns a stretch of a video into a file.
//!
//! The mpv the app ships can encode (`--o=…`), so no other program is
//! needed. Everything here is pure: the app runs the result, and the tests
//! check it without a video.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    /// H.264 + AAC: plays everywhere
    Mp4,
    /// VP9 + Opus
    Webm,
    Gif,
    /// animated WebP: better looking and lighter than a GIF
    Webp,
    /// only the sound
    Mp3,
}

impl Format {
    pub fn ext(self) -> &'static str {
        match self {
            Format::Mp4 => "mp4",
            Format::Webm => "webm",
            Format::Gif => "gif",
            Format::Webp => "webp",
            Format::Mp3 => "mp3",
        }
    }
    fn animation(self) -> bool {
        matches!(self, Format::Gif | Format::Webp)
    }
}

/// What the clip editor asks for.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipSpec {
    /// seconds in the video
    pub start: f64,
    pub end: f64,
    pub format: Format,
    /// shape to crop to, [width, height]; None = the whole picture
    #[serde(default)]
    pub aspect: Option<[u32; 2]>,
    /// where the crop sits: 0 = left / top, 0.5 = centre, 1 = right / bottom
    #[serde(default = "half")]
    pub focus: f64,
    /// longest height of the result; None = as it is
    #[serde(default)]
    pub height: Option<u32>,
    /// 1 (small file) – 3 (best looking)
    #[serde(default = "two")]
    pub quality: u8,
    /// aim for a file of this many MB instead of a quality
    #[serde(default)]
    pub max_mb: Option<f64>,
    #[serde(default = "one")]
    pub speed: f64,
    /// mpv track ids; None = without
    #[serde(default)]
    pub audio: Option<i64>,
    #[serde(default)]
    pub subs: Option<i64>,
    /// subtitle delay set in the player
    #[serde(default)]
    pub sub_delay: f64,
    /// fade in and out
    #[serde(default)]
    pub fade: bool,
}

fn half() -> f64 {
    0.5
}
fn two() -> u8 {
    2
}
fn one() -> f64 {
    1.0
}

/// Longest clip, and longest animation (they get huge).
pub const MAX_SECS: f64 = 30.0 * 60.0;
pub const MAX_ANIMATION_SECS: f64 = 60.0;
const FADE: f64 = 0.5;

impl ClipSpec {
    /// Seconds the result lasts.
    pub fn duration(&self) -> f64 {
        (self.end - self.start) / self.speed
    }

    pub fn check(&self) -> Result<(), String> {
        let ok = |v: f64| v.is_finite();
        if !(ok(self.start) && ok(self.end) && ok(self.speed) && ok(self.focus) && ok(self.sub_delay)) || self.start < 0.0 {
            return Err("clip no válido".into());
        }
        if !(0.25..=4.0).contains(&self.speed) {
            return Err("clip no válido".into());
        }
        if self.end - self.start < 0.2 {
            return Err("el clip es demasiado corto".into());
        }
        if self.end - self.start > MAX_SECS {
            return Err("el clip no puede durar más de 30 minutos".into());
        }
        if self.format.animation() && self.duration() > MAX_ANIMATION_SECS {
            return Err("un GIF o WebP no puede durar más de 1 minuto".into());
        }
        if self.aspect.is_some_and(|[w, h]| w == 0 || h == 0 || w > 100 || h > 100) || self.height.is_some_and(|h| !(64..=4320).contains(&h)) {
            return Err("clip no válido".into());
        }
        if self.max_mb.is_some_and(|m| !m.is_finite() || m < 0.5) {
            return Err("clip no válido".into());
        }
        if self.format == Format::Mp3 && self.audio.is_none() {
            return Err("elige una pista de audio para el clip".into());
        }
        Ok(())
    }

    /// Bitrates (video, audio) in kbit/s that fit `max_mb`.
    fn budget(&self) -> Option<(u32, u32)> {
        let mb = self.max_mb?;
        // 6% for the container and the encoder's overshoot
        let total = mb * 8.0 * 1024.0 * 1024.0 / 1000.0 / self.duration() * 0.94;
        let audio = match self.audio {
            None => 0.0,
            Some(_) => (total * 0.15).clamp(32.0, 160.0),
        };
        Some(((total - audio).clamp(40.0, 60_000.0) as u32, audio as u32))
    }

    fn video_filter(&self) -> String {
        let mut f: Vec<String> = Vec::new();
        if let Some([w, h]) = self.aspect {
            let p = self.focus.clamp(0.0, 1.0);
            f.push(format!(
                "crop=w='trunc(min(iw,ih*{w}/{h})/2)*2':h='trunc(min(ih,iw*{h}/{w})/2)*2':x='(iw-ow)*{p:.4}':y='(ih-oh)*{p:.4}'"
            ));
        }
        // even sizes (yuv420p needs them) and never larger than the source
        let h = self.height.or(self.format.animation().then_some(360)).unwrap_or(4320);
        f.push(format!("scale=w=-2:h='trunc(min(ih,{h})/2)*2':flags=lanczos"));
        f.push("setsar=1".into());
        if self.speed != 1.0 {
            f.push(format!("setpts=(PTS-{s:.3}/TB)/{v}+{s:.3}/TB", s = self.start, v = self.speed));
        }
        if self.fade {
            let d = self.fade_secs();
            f.push(format!("fade=t=in:st={:.3}:d={d:.3}", self.start));
            f.push(format!("fade=t=out:st={:.3}:d={d:.3}", self.out_end() - d));
        }
        if self.format.animation() {
            f.push(format!("fps={}", [10, 15, 20][self.level()]));
        } else {
            // 8-bit: 10-bit H.264 does not play in browsers, TVs or phones
            f.push("format=yuv420p".into());
        }
        format!("--vf=lavfi=[{}]", f.join(","))
    }

    fn audio_filter(&self) -> Option<String> {
        let mut f: Vec<String> = Vec::new();
        if self.speed != 1.0 {
            let (s, v) = (self.start, self.speed);
            // atempo takes 0.5–2 at a time
            let mut left = v;
            while left > 2.0 {
                f.push("atempo=2".into());
                left /= 2.0;
            }
            while left < 0.5 {
                f.push("atempo=0.5".into());
                left /= 0.5;
            }
            f.push(format!("atempo={left}"));
            // keep it in step with the video when the first samples come
            // from a little before the start
            f.push(format!("asetpts=PTS-(STARTPTS-{s:.3}/TB)*(1-1/{v})"));
        }
        if self.fade {
            let d = self.fade_secs();
            f.push(format!("afade=t=in:st={:.3}:d={d:.3}", self.start));
            f.push(format!("afade=t=out:st={:.3}:d={d:.3}", self.out_end() - d));
        }
        (!f.is_empty()).then(|| format!("--af=lavfi=[{}]", f.join(",")))
    }

    fn fade_secs(&self) -> f64 {
        FADE.min(self.duration() / 3.0)
    }
    /// The end in the filtered timeline, which starts at `start`.
    fn out_end(&self) -> f64 {
        self.start + self.duration()
    }
    fn level(&self) -> usize {
        (self.quality.clamp(1, 3) - 1) as usize
    }

    /// mpv's arguments (without the program) to write the clip of `input`
    /// to `out`.
    pub fn args(&self, input: &str, out: &str) -> Vec<String> {
        let mut a = base_args();
        a.push(format!("--start={:.3}", self.start));
        a.push(format!("--end={:.3}", self.out_end()));
        a.push(self.audio.filter(|_| !self.format.animation()).map_or("--aid=no".into(), |i| format!("--aid={i}")));
        if self.format == Format::Mp3 {
            a.push("--vid=no".into());
            a.push("--sid=no".into());
        } else {
            a.push(self.video_filter());
            match self.subs {
                Some(i) => {
                    a.push(format!("--sid={i}"));
                    if self.sub_delay != 0.0 {
                        a.push(format!("--sub-delay={:.3}", self.sub_delay));
                    }
                }
                None => a.push("--sid=no".into()),
            }
        }
        if self.audio.is_some() && !self.format.animation() {
            a.extend(self.audio_filter());
        }
        a.extend(self.codecs());
        a.push(format!("--o={out}"));
        a.push("--".into());
        a.push(input.into());
        a
    }

    fn codecs(&self) -> Vec<String> {
        let l = self.level();
        let budget = self.budget();
        let audio_kbps = budget.map_or([128, 160, 256][l], |b| b.1.max(32));
        let v = |s: String| format!("--ovcopts={s}");
        let mut a: Vec<String> = vec![format!("--of={}", self.format.ext())];
        match self.format {
            Format::Mp4 => {
                a.push("--ovc=libx264".into());
                a.push(v(match budget {
                    Some((k, _)) => format!("preset=medium,b={k}k,maxrate={}k,bufsize={}k", k + k / 4, k),
                    None => format!("preset=fast,crf={}", [27, 21, 17][l]),
                }));
                a.push("--ofopts=movflags=+faststart".into());
                a.push("--oac=aac".into());
                a.push(format!("--oacopts=b={audio_kbps}k"));
            }
            Format::Webm => {
                a.push("--ovc=libvpx-vp9".into());
                a.push(v(match budget {
                    Some((k, _)) => format!("deadline=good,cpu-used=5,row-mt=1,b={k}k,maxrate={}k,bufsize={}k", k + k / 4, k),
                    None => format!("deadline=good,cpu-used=5,row-mt=1,b=0,crf={}", [40, 32, 25][l]),
                }));
                a.push("--oac=libopus".into());
                a.push(format!("--oacopts=b={audio_kbps}k"));
            }
            Format::Gif => a.push("--ovc=gif".into()),
            Format::Webp => {
                a.push("--ovc=libwebp_anim".into());
                a.push(v(format!("quality={}", [55, 72, 88][l])));
            }
            Format::Mp3 => {
                a.push("--oac=libmp3lame".into());
                a.push(format!("--oacopts=b={}k", budget.map_or([128, 192, 320][l], |b| (b.0 + b.1).clamp(32, 320))));
            }
        }
        a
    }
}

fn base_args() -> Vec<String> {
    [
        "--no-config",
        "--hwdec=no",
        "--network-timeout=60",
        // the same external subtitles as the player, so track ids match
        "--sub-auto=fuzzy",
        // one line per frame: how far it got (see `progress`)
        "--term-status-msg=CLIP ${=time-pos}",
    ]
    .map(String::from)
    .to_vec()
}

/// The position in one of mpv's status lines.
pub fn progress(line: &str) -> Option<f64> {
    line.trim().rsplit("CLIP ").next()?.trim().parse().ok().filter(|_| line.contains("CLIP "))
}

/// Joins finished clips, in order, into one MP4 of the given size.
pub fn join_args(inputs: &[String], out: &str, width: u32, height: u32) -> Vec<String> {
    let (w, h) = (width.clamp(64, 3840) / 2 * 2, height.clamp(64, 3840) / 2 * 2);
    let mut a = base_args();
    a.push("--sid=no".into());
    a.push(format!(
        "--vf=lavfi=[scale={w}:{h}:force_original_aspect_ratio=decrease:flags=lanczos,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p]"
    ));
    a.push("--audio-samplerate=48000".into());
    a.push("--audio-channels=stereo".into());
    for s in ["--of=mp4", "--ovc=libx264", "--ovcopts=preset=fast,crf=20", "--ofopts=movflags=+faststart", "--oac=aac", "--oacopts=b=192k"] {
        a.push(s.into());
    }
    a.push(format!("--o={out}"));
    a.push("--".into());
    a.extend(inputs.iter().cloned());
    a
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec(v: serde_json::Value) -> ClipSpec {
        serde_json::from_value(v).unwrap()
    }

    #[test]
    fn plain_clip() {
        let s = spec(serde_json::json!({ "start": 10.0, "end": 25.5, "format": "mp4", "audio": 2 }));
        s.check().unwrap();
        let a = s.args("http://127.0.0.1:1/s/x/0/0/a.mkv", "/c/a.part");
        for want in ["--start=10.000", "--end=25.500", "--aid=2", "--sid=no", "--of=mp4", "--o=/c/a.part"] {
            assert!(a.iter().any(|x| x == want), "{want} in {a:?}");
        }
        assert!(!a.iter().any(|x| x.starts_with("--af")));
        // the input goes last, after `--`: never read as an option
        assert_eq!(a[a.len() - 2], "--");
        assert!(a.last().unwrap().ends_with("a.mkv"));
    }

    #[test]
    fn speed_moves_the_end() {
        let s = spec(serde_json::json!({ "start": 10, "end": 16, "format": "mp4", "audio": 1, "speed": 2, "fade": true }));
        assert_eq!(s.duration(), 3.0);
        let a = s.args("i", "o").join(" ");
        assert!(a.contains("--end=13.000"));
        assert!(a.contains("setpts=(PTS-10.000/TB)/2+10.000/TB"));
        assert!(a.contains("fade=t=out:st=12.500"));
        assert!(a.contains("atempo=2"));
        let slow = spec(serde_json::json!({ "start": 0, "end": 4, "format": "mp4", "audio": 1, "speed": 0.25 })).args("i", "o").join(" ");
        assert!(slow.contains("atempo=0.5,atempo=0.5"));
    }

    #[test]
    fn size_budget() {
        let s = spec(serde_json::json!({ "start": 0, "end": 30, "format": "mp4", "audio": 1, "maxMb": 10 }));
        let (v, a) = s.budget().unwrap();
        let mb = (v + a) as f64 * 1000.0 * 30.0 / 8.0 / 1048576.0;
        assert!(mb < 10.0 && mb > 9.0, "{mb}");
    }

    #[test]
    fn refuses_nonsense() {
        let bad = |v| spec(v).check().is_err();
        assert!(bad(serde_json::json!({ "start": 5, "end": 5.1, "format": "mp4" })));
        assert!(bad(serde_json::json!({ "start": -1, "end": 5, "format": "mp4" })));
        assert!(bad(serde_json::json!({ "start": 0, "end": 4000, "format": "mp4" })));
        assert!(bad(serde_json::json!({ "start": 0, "end": 90, "format": "gif" })));
        assert!(bad(serde_json::json!({ "start": 0, "end": 9, "format": "mp3" })));
        assert!(bad(serde_json::json!({ "start": 0, "end": 9, "format": "mp4", "speed": 0 })));
        assert!(!bad(serde_json::json!({ "start": 0, "end": 9, "format": "gif" })));
    }

    #[test]
    fn status_lines() {
        assert_eq!(progress("CLIP 12.500000"), Some(12.5));
        assert_eq!(progress("\u{1b}[KCLIP 3.0"), Some(3.0));
        assert_eq!(progress("CLIP "), None);
        assert_eq!(progress("12.5"), None);
    }
}
