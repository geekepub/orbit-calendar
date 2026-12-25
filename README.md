# Orbit Calendar

[中文使用说明](README_zh.md)

Plan your day, week, or month in Obsidian and keep your schedule in a single Markdown file. Link events to project notes, move a meeting by dragging it, or edit the schedule directly in your vault.

The interface and the field labels in the Markdown file are in **Simplified Chinese**. Event titles and notes can be in any language. The instructions below use the desktop app. Touch dragging is disabled.

## Try it in a test vault

1. Build the plugin with the commands below, or download the three files from a [GitHub release](https://github.com/geekepub/orbit-calendar/releases).
2. Put `main.js`, `manifest.json`, and `styles.css` together in `.obsidian/plugins/orbit-calendar/` inside your test vault. Reload Obsidian and enable Orbit Calendar under **Settings → Community plugins**.
3. If you already use `Calendar.md` for another purpose, choose a different filename or folder in **Settings → Orbit Calendar** before creating an event.
4. Open the calendar from the ribbon or run **Orbit Calendar: 打开日历**. Double-click an empty date in the month view. Enter a title, choose **选择笔记** to link an existing note, then click outside the editor to save.
5. Run **Orbit Calendar: 打开日程文件** to see the event in Markdown.

## Work with your schedule

- Drag across time slots in the day or week view to create an event. Drag the body to move it or an edge to change its duration. Release to save, or press Escape while dragging to cancel.
- Click outside the editor, close it, press Escape, or press Enter in the title field to save automatically. Empty drafts are skipped. If saving fails, the editor keeps your input so you can try again.
- Click an event to select it. Its background matches the type stripe. Double-click or press Enter to edit, or press Escape to clear the selection. A light tint marks weekends.
- In the editor, choose **＋ 自定义** to name a type. Pick a swatch or open **自定义颜色** for a grid, spectrum, and sliders. The type is added when you save the event.
- Filter by event type in the sidebar. To change a color or rename a type, right-click its name.
- Use the plugin settings to move or rename the schedule file and select your default view.

### Event shortcuts

Select an event and press **⌘D** on macOS or **Ctrl+D** on Windows to duplicate it in the same time slot. The selected copy appears beside the original and keeps its type, notes, and links. You can move or edit it independently.

| Action | macOS | Windows |
| --- | --- | --- |
| Delete selected event | Delete (⌫) | Delete or Backspace |
| Copy | ⌘C | Ctrl+C or Ctrl+Insert |
| Paste | ⌘V | Ctrl+V or Shift+Insert |
| Undo | ⌘Z | Ctrl+Z |
| Redo | ⇧⌘Z | Ctrl+Y or Ctrl+Shift+Z |

Event copies stay in the current calendar tab. The plugin keeps up to 30 event changes in memory per session. Moving or renaming the schedule file, or renaming or deleting a type, clears the history. Text fields keep their usual shortcuts.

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

## Day and week views

A 15-minute event takes up a quarter of an hour on the timeline. Events that meet on the hour stack vertically and use the full column width when no other events overlap.

## Privacy and export

Orbit Calendar works locally without an account or network connection. The note picker caches Markdown paths in memory for search. It does not read note contents to build that list. The folder picker lists folders, filtering the full file list on older versions of Obsidian.

Click the download icon in the calendar toolbar to preview the event count and export an iCalendar (.ics) file. Choose the current week (Monday through Sunday), the current month, a custom range including both dates, or all events. Events that overlap the range retain their full duration.

On macOS and Windows, each export defaults to your system Downloads folder. Click **选择文件夹…** to choose a different folder for this export. The **导出全部日程为 iCalendar (.ics)** command opens the dialog with all events selected on desktop. Mobile exports stay beside the schedule file. Existing files are preserved by adding a number to the new filename.

The export includes hidden events, remarks, and linked note names. Review it before sharing. Later edits require a new export.

## Build and test

Use Node.js 26 and run these commands from the repository root.

```sh
npm ci
npm run build
npm test
```

The build generates `main.js`. Tests use an in-memory vault and a simulated Obsidian API.

## Release process

On `main`, update the version in `manifest.json`, `package.json`, and `package-lock.json` and write bilingual release notes in `RELEASE_NOTES.md`. Commit the changes, then push the commit and a new `X.Y.Z` tag together. Omit the `v` prefix.

```sh
version=$(node -p "require('./manifest.json').version")
git tag "$version" && git push --atomic origin main "refs/tags/$version"
```

The [release workflow](.github/workflows/release.yml) checks the version, builds and tests the plugin, and attests `main.js`, `manifest.json`, and `styles.css`. After all checks pass, it publishes a stable GitHub Release with those files and marks it as Latest. Pushing only `main` skips the release. A manual run on `main` creates a draft only.

## License

[MIT](LICENSE) © 2026 geekepub
