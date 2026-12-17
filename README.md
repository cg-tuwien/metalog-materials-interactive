# Metalog Materials: interactive viewer

Interactive viewer for the paper "Metalog Materials" (SIGGRAPH Asia 2026, ACM TOG 45:6)
by Hiroyuki Sakai\*, Saip-Can Hasbay\*, Christian Freude, Michael Wimmer and David Hahn
(\* joint first authors).

**Viewer:** https://cg-tuwien.github.io/metalog-materials-interactive/

It shows the figures of the paper and of the supplementary document in an image viewer
with zoom and pan, and interactive demos of metalog distributions and metalog materials.

- Project page: https://www.cg.tuwien.ac.at/MM
- Paper: https://doi.org/10.1145/3842563
- Code: https://github.com/cg-tuwien/metalog-materials

## This repository

It holds the generated static page (HTML, JavaScript, images) that GitHub Pages serves.
The page is built from the sources of the paper by a script that is not part of this
repository. Each upload replaces the repository with a single new commit, so changes
made here are lost.

To view the page locally, serve the folder over HTTP (the image viewer does not work
from `file://`), then open http://localhost:8000:

```
python3 -m http.server 8000
```

## Third-party software

JERI 1.1.0 (Disney Research) with OpenEXR 2.2, React 15.6.1, KaTeX 0.19.1, the Inter
font, and icons from Font Awesome Free and Academicons. Their licences are in the
`LICENSE-*.txt` files and `PATENTS-react.txt`.
