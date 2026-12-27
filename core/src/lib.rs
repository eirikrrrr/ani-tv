//! Anime TV core: the parts of the app that do not need a window, so they can
//! be built and tested anywhere (CI, headless machines).
//!
//! - `discord`: Rich Presence ("Watching <series>").
//! - `release`: release-name parsing (episode, resolution, languages).
//! - `scene`: release names of films and non-anime series (year, season, languages).
//! - `sources`: user-configured sources (Torznab, RSS, Stremio addons) → normalized releases.
//! - `addons`: the Stremio addon protocol (manifests, streams, id mapping).
//! - `torrent`: torrent streaming (librqbit) served on a local URL for the player.
//! - `rank`: match releases to an episode and order them by preferences.
//! - `clip`: cut clips out of a video (mpv's encoder).
//! - `files`: tidy names, finished downloads in their folder, note bundles.
//! - `dlna`: find smart TVs on the network and play on them (UPnP AV).
//! - `room`: watch-together rooms on the local network (relay + discovery).

pub mod addons;
pub mod clip;
pub mod discord;
pub mod dlna;
pub mod files;
pub mod rank;
pub mod release;
pub mod room;
pub mod scene;
pub mod sources;
pub mod torrent;
