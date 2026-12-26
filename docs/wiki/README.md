# Wiki / 文档索引

This directory contains the GitHub Wiki source documents in two languages. **All links in these pages are already GitHub Wiki-compatible** — `[[Page]]` links point to other Wiki pages, and every other link uses an absolute URL to `embarce/desktop-fish-tank` on `master` (including the Home page image), so no relative paths break when published.

本目录包含中英两套 GitHub Wiki 源文档。**页面内所有链接均已适配 GitHub Wiki**：`[[Page]]` 为 Wiki 内页链接，其余链接（含首页配图）均指向 `embarce/desktop-fish-tank` 的 `master` 分支绝对地址，发布后不会出现相对路径 404。

| Language | Pages |
| --- | --- |
| English | [Home](en/Home.md) · [Features](en/Features.md) · [FAQ](en/FAQ.md) · [Development](en/Development.md) |
| 简体中文 | [首页](Home.md) · [功能指南](Features.md) · [常见问题](FAQ.md) · [开发与贡献](Development.md) |

## Publish / 发布方式

Copy one language's four files into the Wiki repository under the page names `Home.md`, `Features.md`, `FAQ.md`, `Development.md` (no further link rewriting needed):

```sh
git clone https://github.com/embarce/desktop-fish-tank.wiki.git /tmp/desktop-fish-tank.wiki
cp docs/wiki/en/{Home,Features,FAQ,Development}.md /tmp/desktop-fish-tank.wiki/
cd /tmp/desktop-fish-tank.wiki && git add . && git commit -m "Fix Wiki links" && git push
```

将任一语言的四个文件复制到 Wiki 仓库，命名为 `Home.md` / `Features.md` / `FAQ.md` / `Development.md` 即可，无需再改链接。注意两套语言共用同一套页面名，同一时间只能发布其中一套；若要在同一个 Wiki 中同时提供双语，可把另一套命名为 `Home-zh-CN` / `Features-zh-CN` 等，并把语言切换链接改为 `[[Home-zh-CN|简体中文]]` 形式。
