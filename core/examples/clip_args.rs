//! Prints mpv's arguments for a clip, one per line, to try them by hand:
//!   cargo run -p anime-tv-core --example clip_args -- '{"start":10,"end":16,"format":"mp4","audio":1}' in.mkv out.mp4
//!   cargo run -p anime-tv-core --example clip_args -- join out.mp4 1280 720 a.mp4 b.mp4

use anime_tv_core::clip::{join_args, ClipSpec};

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let args = if a[0] == "join" {
        join_args(&a[4..], &a[1], a[2].parse().unwrap(), a[3].parse().unwrap())
    } else {
        let s: ClipSpec = serde_json::from_str(&a[0]).unwrap();
        s.check().unwrap();
        s.args(&a[1], &a[2])
    };
    args.iter().for_each(|x| println!("{x}"));
}
