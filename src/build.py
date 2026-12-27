import pathlib, sys, os
# Nov 15, 2026: the site folder is the argument (default: the parent of this file); sources in its src/
d = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
part = (d / 'src/app.part.html').read_text()
core = (d / 'src/iunits-v4.js').read_text()
app = (d / 'src/app.js').read_text()
assert '</script' not in core and '</script' not in app
html = (part + '\n<script src="https://cdn.jsdelivr.net/npm/delaunator@5.0.1/delaunator.min.js"></script>\n'
        '<script id="iu-core">\n' + core + '\n</script>\n<script>\n' + app + '\n</script>\n')
(d / 'src/app.fragment.html').write_text(html)      # the page without the document skeleton (the Nov 3 artifact used this form)
# the site page: a full document
skel = ('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
        '<style>:root{color-scheme:light;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}body{margin:0;font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}</style>'
        '</head><body>' + html + '</body></html>')
(d / 'index.html').write_text(skel)
print('index.html', len(html), 'bytes')
