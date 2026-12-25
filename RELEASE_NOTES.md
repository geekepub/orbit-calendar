## 中文

**按日期导出日程，自选保存位置。** 点击日历右上角的下载图标，在导出前核对日期和日程数量。

- **导出范围**　可选本周（周一至周日）、本月、自定义日期区间或所有日程。自定义区间包含首尾两天。匹配的跨天日程保留完整起止时间，筛选隐藏的日程也会导出。
- **保存位置**　macOS 和 Windows 默认使用系统下载文件夹。点击「选择文件夹…」可更改本次导出的位置。同名文件自动加序号。移动端仍保存到日程文件所在的文件夹。
- **时间轴修复**　日、周视图中 15 分钟日程的边缘与时间刻度对齐，标题垂直居中。前一条日程在整点结束、下一条在整点开始时，两条日程上下排列。

升级无需迁移日程。手动安装时，将 `main.js`、`manifest.json` 和 `styles.css` 放入库内的 `.obsidian/plugins/orbit-calendar/`，保留已有的 `data.json`，然后重新加载插件。[中文使用说明](https://github.com/geekepub/orbit-calendar/blob/0.1.3/README_zh.md)

## English

**Choose what to export and where to save it.** Click the download icon in the calendar toolbar to preview the dates and event count.

- **Export range** — Choose this week (Monday through Sunday), this month, a custom inclusive date range, or all events. Exports include hidden event types and preserve the full duration of events that overlap the range.
- **Save location** — On macOS and Windows, exports default to the system Downloads folder. Choose a different folder for an individual export. Duplicate filenames get a numeric suffix. Mobile exports stay beside the schedule file.
- **Timeline fix** — In day and week views, 15-minute events align with the time grid and have vertically centered titles. Events that meet on the hour now stack vertically.

No data migration is required. For manual installation, put `main.js`, `manifest.json`, and `styles.css` in `.obsidian/plugins/orbit-calendar/` inside your vault. Keep your existing `data.json` and reload the plugin. [English guide](https://github.com/geekepub/orbit-calendar/blob/0.1.3/README.md)
