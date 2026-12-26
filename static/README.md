# Apercu brand assets

These are the visual assets of the Apercu page. They are self-hosted so the page makes no third-party requests.

| File | Use |
| --- | --- |
| `logo.svg` | Header logo and SVG favicon |
| `icons/favicon-32.png` | 32 px browser favicon (also served at `/favicon.ico`) |
| `icons/icon-180.png` | 180 px home screen icon for iOS (the `apple-touch-icon` link points to it) |
| `icons/icon-192.png` | 192 px web app icon for `site.webmanifest` |

## Logo

The mark is a ribbon-style letter A drawn as SVG with two violet gradients (pale lilac to vivid violet) and a dark fold at the lower right. Brand colours: paper `#F6F5FB`, ink `#1B1829`, violet `#6A48E8`, dark violet `#5233C9`, soft violet `#F0ECFD`.

## Fonts

Clash Display by Indian Type Foundry, from Fontshare: https://www.fontshare.com/fonts/clash-display

License: ITF Free Font License, free for personal and commercial use. See `fonts/README.txt`. The page self-hosts three subsets (weights 400, 500 and 600) that cover Basic Latin, Latin-1, general punctuation and the euro and trademark signs. The font files are not stored in this repository.

## Other images

The 512 px web app icon and the 1200 x 630 link preview image are not stored in this repository either. To rebuild them, render `logo.svg` in a browser at the needed size on a white background for the app icons, on a transparent background for the favicon, and build the 1200 x 630 link image with Clash Display on the paper colour. Keep the same file names (`icons/icon-512.png`, `og-image.png`) so the HTML links still work.
