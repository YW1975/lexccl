#!/usr/bin/env python3
"""Link an existing visual overview and query page without changing either one."""
import argparse
import html
import json
from pathlib import Path
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--overview', required=True, type=Path)
    parser.add_argument('--query', required=True, type=Path)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    overview, query = args.overview.resolve(), args.query.resolve()
    output = (args.output or query.parent / 'GRAPH_VIEWS.html').resolve()
    for source in (overview, query):
        if not source.is_file() or source.suffix.lower() != '.html':
            raise ValueError('expected an existing local HTML page: ' + str(source))
    if output in (overview, query) or output.suffix.lower() != '.html':
        raise ValueError('output must be a separate .html file')
    # Relative URLs keep the set portable when the three pages share a directory;
    # otherwise use a percent-encoded file URI. No supplied path becomes JS code.
    from urllib.parse import quote
    def url(p):
        return quote(p.name) if p.parent == output.parent else p.as_uri()
    a, b = html.escape(url(overview), quote=True), html.escape(url(query), quote=True)
    page = '''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>代码图谱 · 展示与查询</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#101622;color:#e2ebf8;font:14px/1.45 system-ui,sans-serif}
header{padding:12px 20px;border-bottom:1px solid #35445a;display:flex;align-items:center;gap:16px;flex-wrap:wrap}
strong{font-size:18px}nav{display:flex;gap:6px}button,a{font:inherit;border:1px solid #4b627e;border-radius:6px;padding:7px 14px;color:inherit;background:#1a293e;cursor:pointer;text-decoration:none}
button[aria-selected=true]{background:#315c70;border-color:#88dfd4}button:focus-visible,a:focus-visible{outline:2px solid #88dfd4}
#note{font-size:12px;color:#b4c5d9;margin:0;padding:8px 20px}iframe{display:block;border:0;width:100%;height:calc(100vh - 108px);min-height:400px}iframe[hidden]{display:none}#standalone{margin-left:auto;font-size:12px}
</style></head><body><header><strong>代码图谱</strong><nav role="tablist" aria-label="切换图谱视图">
<button id="overview-tab" role="tab" aria-controls="overview-frame" aria-selected="true">全景展示</button>
<button id="query-tab" role="tab" aria-controls="query-frame" aria-selected="false">搜索与调用链</button>
</nav><a id="standalone" href="OVERVIEW_URL" target="_blank" rel="noopener">独立打开当前页面 ↗</a></header>
<p id="note"></p>
<iframe id="overview-frame" title="聚合全景图" src="OVERVIEW_URL"></iframe>
<iframe id="query-frame" title="代码图谱搜索与调用链" data-src="QUERY_URL" hidden></iframe>
<script>
const $=id=>document.getElementById(id);
function switchView(name){
 const overview=name==='overview';
 $('overview-frame').hidden=!overview;$('query-frame').hidden=overview;
 if(!overview&&!$('query-frame').getAttribute('src'))$('query-frame').src=$('query-frame').dataset.src;
 $('overview-tab').setAttribute('aria-selected',String(overview));$('query-tab').setAttribute('aria-selected',String(!overview));
 $('standalone').href=overview?$('overview-frame').src:$('query-frame').src;
 $('note').textContent=overview?'聚合全景用于观察整体结构；沿用原页面，可能需要联网加载图形库。该页与查询页是独立快照，不保证同一生成时间。':'搜索函数、符号和 skill，筛选关系并查看有向调用链。新鲜度以页面内说明为准。切换会保留两页各自状态，尚不自动同步选中节点。';
 location.hash=name;
}
$('overview-tab').onclick=()=>switchView('overview');$('query-tab').onclick=()=>switchView('query');
switchView(location.hash==='#query'?'query':'overview');
</script></body></html>'''
    page = page.replace('OVERVIEW_URL', a).replace('QUERY_URL', b)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(page, encoding='utf-8')
    print(json.dumps({'output': str(output), 'overview': str(overview), 'query': str(query)}, ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError) as exc:
        print('code-graph-view: ' + str(exc), file=sys.stderr)
        sys.exit(1)
