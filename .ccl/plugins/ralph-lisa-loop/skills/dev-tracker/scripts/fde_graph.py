"""Permit only the shipped graph viewer, in an opaque sandbox without network access."""
import base64
import hashlib
import json
from pathlib import Path

def graph_csp(body):
    try:
        assets=Path(__file__).resolve().parents[2]/'code-graph-view/scripts'
        js=(assets/'viewer.js').read_text(encoding='utf-8')
        template=(assets/'viewer.html').read_text(encoding='utf-8').replace('/* VIEWER_CSS */',(assets/'viewer.css').read_text(encoding='utf-8')).replace('/* VIEWER_JS */',js)
        prefix,suffix=template.split('/* GRAPH_DATA */')
        html=body.decode('utf-8')
        if not html.startswith(prefix) or not html.endswith(suffix):return None
        payload=html[len(prefix):-len(suffix)]
        # The renderer escapes all '<'; disallow closing script tags or HTML injection.
        if '<' in payload:return None
        data=json.loads(payload)
        if not isinstance(data,dict) or not isinstance(data.get('nodes'),list) or not isinstance(data.get('links'),list):return None
        digest=base64.b64encode(hashlib.sha256(js.encode()).digest()).decode()
        return "sandbox allow-scripts; default-src 'none'; script-src 'sha256-"+digest+"'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"
    except (ValueError,OSError,UnicodeError):return None
