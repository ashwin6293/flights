"""Builds index.html: inlines the CSS and the src/*.js modules into one page."""
import re, pathlib
root = pathlib.Path(__file__).parent
modules = ['bcbp', 'geo', 'maps', 'scan', 'store', 'providers']
parts = []
for m in modules:
    code = (root / 'src' / f'{m}.js').read_text()
    names = re.findall(r'^export (?:async )?(?:function|const|let|class) (\w+)', code, re.M)
    code = re.sub(r'^export ', '', code, flags=re.M)
    parts.append(f'// ===== {m}.js =====\nconst {{ {", ".join(names)} }} = (() => {{\n{code}\nreturn {{ {", ".join(names)} }};\n}})();\n')
main = (root / 'src' / 'main.js').read_text()
js = '\n'.join(parts) + '\n// ===== main.js =====\n' + main
css = (root / 'src' / 'app.css').read_text()
html = (root / 'src' / 'index.template.html').read_text().replace('/*CSS*/', css).replace('//JS', js)
(root / 'index.html').write_text(html)
print('index.html', len(html), 'bytes')
