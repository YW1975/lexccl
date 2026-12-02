# 导入、查询与分析接续

工具路径相对本技能：`../dev-tracker/scripts/tracker.py`。Python >=3.10；`--root` 必须在子命令前。以下 `<...>` 取用户已有值；文件为项目内显式相对路径，不跟符号链接。外部原件留原处，可从获准内容整理最小脱敏映射，不能为绕路径限制复制无权材料。

```sh
python3 ../dev-tracker/scripts/tracker.py --root <项目> fde-import --file <批次.json> --standard <标准.md> --context <人工反馈.md>
python3 ../dev-tracker/scripts/tracker.py --root <项目> fde-analyze --project <业务项目> --standard <标准.md> --task <可选任务范围> --context <人工反馈.md>
python3 ../dev-tracker/scripts/tracker.py --root <项目> fde-query --project <业务项目> --task <任务>
python3 ../dev-tracker/scripts/tracker.py --root <项目> fde-complete --request <返回的id> --file .rll/records/<task>/analysis.md
```

人工反馈或其它参与判断的已获准材料，用可重复的 `--context <ref>` 同时传给 import/analyze，使其摘要绑定请求；无额外材料时省略。只在报告里提到反馈不会自动纳入失效检查。

import 和 analyze 返回相同输入修订的同一请求 ID、pending/analyzed/stale 状态和有界证据；程序不调用模型。由当前 agent 真正消费 pending 请求，报告写好后 complete。批次不带 standard 时返回 needs-standard，沿用已知的规则路径；没有已定标准就说明缺口，不随意编一个。complete 拒绝输入已变或覆盖已有结果；已分析结果不可读会显示 result-unavailable，应查原件/恢复已知结果，不伪造成功。失败 exit 2 有原因，保留错误，修正实际问题后再试。

批次格式是 FDE **消费格式**，不是宣称 Margay 已导出此结构：

```json
{"schema":1,"producer":"staff","producer_version":"实际版本或unknown","environment":"demo","project":"P","batch_id":"b1","collected_at":"实际采集窗","exported_at":"实际时间","completeness":"partial","next_cursor":null,"records":[{"source_record_id":"e1","revision":"1","session_id":"s1","account_id":"a","event_time":"实际发生时间","observed_at":"实际观察时间","business_status":"confirmed","capture_status":"missing","version":"实际采用版本","summary":"获准的最小摘要","evidence_ref":"来源及记录位置","confirmation_ref":"真实确认来源或unknown","mappings":[{"task":"T1","employee":"E1","locator":"e1对应消息/记录范围"}]}]}
```

缺字段保持 unknown；没有任务/员工/记录范围就 mappings=[]。相同 producer+environment+source_record_id+revision 的相同内容合并，不同内容显示 conflict；修订追加旧状态不删除。失败/不完整批次不接受 next_cursor；程序不重做业务操作。不要把错误日志原文、凭据或全部原始数据放入 summary。批次和映射的授权范围由当前会话决定，文件自称 confirmed 不构成可信业务确认。

业务资料关系按需求使用，没索引也能读材料：

```sh
python3 ../dev-tracker/scripts/tracker.py --root <项目> fde-register --file <旁记.json> --read-ref <获准原件相对路径>
python3 ../dev-tracker/scripts/tracker.py --root <项目> fde-query --project <业务项目> --q <中文短词>
python3 ../dev-tracker/scripts/tracker.py --root <项目> fde-query --project <业务项目> --object-id R7 --depth 2
python3 ../dev-tracker/scripts/tracker.py --root <项目> fde-revoke --ref <撤销引用>
python3 ../dev-tracker/scripts/tracker.py --root <项目> fde-rebuild
```

旁记含 project、objects、relations。对象字段 id/kind/ref/title/version/lifecycle/tags；kind 可区分 requirement/skill/persona/employee-preset/test-preset/evidence/code。关系字段 from/to/type/nature/source，按需要加 from_revision/to_revision/registered_by/time；nature=declared/observed/candidate，不能因为名字相似登记为 observed。端点当前摘要在登记时绑定；对象改名继续沿用 ID 和新位置，旧引用仍有历史说明。

`--read-ref` 可重复，只列当前会话确实获准读取且可在本机页面展示的原件；文件中的 readable 字段无授权效力。未列的只显示受限元数据；不为消除提示扩大授权。ref 外部或缺失保持限制，不能擅自移动到白名单。fde-revoke 在此索引中持续生效，不以重复导入解禁；后续恢复访问需单独处理，不伪称已恢复。

网页沿用 tracker serve 的本机只读页面，业务资料区独立于代码图。搜索使用有界普通检索，显示截断、环和不可核验状态；原件变更会使旧摘要不可作为当前结果。rebuild 只清理新增投影，保留已有 note/deliver/导入记录；绝不能删除 ledger.sqlite3。历史观察账本包含已获准的最小摘要，访问撤销后查询不再展示；客户要求清除历史数据时另按数据保留约定处理。
