# Apercu brand assets

These files are the visual assets the Apercu page uses. They are self-hosted so the page makes no third-party requests.

| File | Use |
| --- | --- |
| `logo.svg` | Header logo and SVG favicon |
| `icons/favicon-32.png` | 32 px browser favicon (also served at `/favicon.ico`) |
| `icons/apple-touch-icon.png` | 180 px home screen icon for iOS |
| `icons/icon-192.png`, `icons/icon-512.png` | Web app icons listed in `site.webmanifest` |
| `og-image.png` | 1200 x 630 link preview image for social shares |
| `fonts/clash-display-{400,500,600}.woff2` | Clash Display in three weights; the page uses only these weights |

## Logo

The mark is a ribbon-style letter A drawn as SVG with two violet gradients (pale lilac to vivid violet) and a dark fold at the lower right. Brand colours: paper `#F6F5FB`, ink `#1B1829`, violet `#6A48E8`, dark violet `#5233C9`, soft violet `#F0ECFD`.

## Fonts

Clash Display by Indian Type Foundry, from Fontshare: https://www.fontshare.com/fonts/clash-display

License: ITF Free Font License, free for personal and commercial use. See `fonts/README.txt`. The three files are subsets that cover Basic Latin, Latin-1, general punctuation and the euro and trademark signs.

## Regenerating the PNG files

Render `logo.svg` in a browser at the needed size on a white background for the app icons, on a transparent background for the favicon, and build the 1200 x 630 link image with Clash Display on the paper colour. Keep the same file names so the HTML links still work.
