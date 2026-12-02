---
name: docs-publisher
description: 回答“把文档发出去”“发布文档站”“文档发到哪里”“设置文档发布目标”“检查文档能不能对外”——把标了【公开】的文档生成站点，审计、经用户授权后推送到项目配置的目标（GitHub Pages / 自有站点 / 本地目录），并核对上线的是不是这个版本。不负责：写交接或使用说明走 delivery-docs；发软件版本走 release-migration；只在本机预览文档用 `docs-publish site`。
invokes: [docs-publish]
---

# 把文档发出去

给任何项目用。发到哪里由这个项目自己的配置（项目根目录的 `docs-publisher.config.json`）决定；配置里没写，就由用户来定——不要猜，不要套本仓或别的项目的选择。

## 1. 目标没定：先设置

```sh
ralph-lisa docs-publish setup --detect        # 只读：git 远端、gh 登录、Pages 状态、文档目录、语言，给出建议
```

把探测结果交给用户（当面，或用户不在电脑旁时经飞书等当前渠道），问清：目标类型、地址、要发的文档目录、谁可以授权发布。再用用户的回答写入：

```sh
ralph-lisa docs-publish setup --type github-pages --repo <git 地址> --branch <分支> [--public-url https://…] \
  --source docs [--authorizer <名字>]... --by <用户> --user-ref <用户原话的出处>
#   --type site  --rsync <user@host:/路径>  或  --command "<上传命令，{dir} {version} 可用>"  [--public-url …]
#   --type local --out-dir <目录> [--archive <x.tar.gz>]
```

每种类型只要自己的字段，缺什么会一次列全。用户在终端前时，直接运行 `ralph-lisa docs-publish setup` 会逐项问。setup 不会去开 GitHub Pages、不建仓库——这些对外操作由用户自己做。

## 2. 哪些文档会出去

只有标题带【公开】的文档（不论在不在 `docs/` 下：对外出口一律要说出来才公开），以及这些文档引用到的图片等文件。仓内私有、仅本地、没标的都不发；只被私有文档引用的图片也不发。用户要发某份文档，就在它的标题里加【公开】——这是用户的决定，不要替用户加。

## 3. 发布

```sh
ralph-lisa docs-publish publish
```

依次：收集公开文档 → 审计（密钥、私有路径、配置的 `privatePathPatterns` / `forbiddenTerms`）→ 断链、引用文件、多语言 → 生成站点 → 复查生成物 → 算出版本 → 授权 → 推送 → 核对上线。任何一步没过都停在推送前，什么都不发。

**授权**：每个版本要用户确认一次。没有确认时 publish 停下，打印目标、文档清单和版本。把这些交给用户；用户同意了，记下：

```sh
ralph-lisa docs-publish authorize --version <版本> --by <用户> --user-ref <用户原话的出处> [--channel feishu|terminal|…]
```

再运行 publish。`--user-ref` 写用户说"同意"的地方（飞书消息、context.md 的那一行等）；用户没说同意，就不要记。内容一改版本就变，旧授权不再适用。用户在终端前时，publish 会直接问，输入 yes 即授权。

## 4. 结果怎么说

- 退出 0：GitHub Pages / 自有站点是"已上线并核对"（线上的版本标记就是本次版本）；本地类型是"本地输出已核对（未上线）"——**本地输出不要说成已上线**。
- 退出 1：停在推送前，按输出里的原因处理（未配置 → setup；检查没过 → 改文档；未授权 → 问用户）。
- 退出 3：已经推送，但上线核对没通过（线上还是别的版本，可能仍在部署或被缓存）或没做（没有公开地址、取不到）。**不要重推**；过一会儿用 `ralph-lisa docs-publish verify` 再核对，把实际情况告诉用户。

每次运行和每次授权都记在 `.dual-agent/docs-publish/events.jsonl`，dev-tracker 的时间线里能看到。

## 其他子命令

```sh
ralph-lisa docs-publish site --dir docs [--serve]     # 本机预览全部文档（不审可见级别、不发送）
ralph-lisa docs-publish audit --dir <path>            # 只做对外安全审计
ralph-lisa docs-publish validate --config <path>      # 只校验配置的共用字段
```

## Doc-oracle integration

The 6 publication dimensions — `public-safety`, `locale-parity`,
`link-integrity`, `build-readiness`, `destination-liveness`,
`public-authorization` — are canonical doc-oracle dimensions, so a
doc-oracle-spec row can name one as its dimension/method and it becomes
load-bearing in the doc-oracle cascade.
