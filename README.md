# Orbit Calendar

[中文使用说明](README_zh.md)

Plan your day, week, or month in Obsidian and keep your schedule in a single Markdown file. Link events to project notes, move a meeting by dragging it, or edit the schedule directly in your vault.

The interface and the field labels in the Markdown file are in **Simplified Chinese**. Event titles and notes can be in any language. The instructions below use the desktop app. Touch dragging is disabled.

## Try it in a test vault

1. Build the plugin with the commands below, or download the three files from a [GitHub release](https://github.com/geekepub/orbit-calendar/releases) when available.
2. Put `main.js`, `manifest.json`, and `styles.css` together in `.obsidian/plugins/orbit-calendar/` inside your test vault. Reload Obsidian and enable Orbit Calendar under **Settings → Community plugins**.
3. If you already use `Calendar.md` for another purpose, choose a different filename or folder in **Settings → Orbit Calendar** before creating an event.
4. Open the calendar from the ribbon or run **Orbit Calendar: 打开日历**. Double-click an empty date in the month view. Enter a title, choose **选择笔记** to link an existing note, then select **保存** to save.
5. Run **Orbit Calendar: 打开日程文件** to see the event in Markdown.

## Work with your schedule

- Drag across time slots in the day or week view to create an event. Drag the body to move it or an edge to change its duration. Release to save, or press Escape while dragging to cancel.
- Filter by event type in the sidebar. To change a color or rename a type, right-click its name.
- Use the plugin settings to move or rename the schedule file and select your default view.

### Edit the Markdown file

Separate events with a blank line. Keep the title, start, and end in that order. Type, linked notes, and remarks are optional.

```md
Design review
- 开始：2027-03-08 10:00
- 结束：2027-03-08 10:45
- 类型：会议
- 关联笔记：[[Projects/Design brief]]
- 备注：Bring the revised sketches.
```

Times use the local 24-hour clock. For an all-day event, use dates without times. The end date is included.

## Privacy and export

Orbit Calendar works locally without an account or network connection. Run **导出全部日程为 iCalendar (.ics)** to save a snapshot beside the Markdown file. The export includes hidden events, remarks, and linked note names. Review it before sharing. Later edits require a new export.

## Build and test

Use Node.js 26 and run these commands from the repository root.

```sh
npm ci
npm run build
npm test
```

The build generates `main.js`. Tests use an in-memory vault and a simulated Obsidian API.

## License

[MIT](LICENSE) © 2026 geekepub
