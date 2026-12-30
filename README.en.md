# Bases Enhanced

Adds formatting, layout, column search, pagination and properties with fixed choices to **Bases** in Obsidian.

[日本語](README.md)

![An FMEA table with long Japanese pills and text shown in full, and centered number columns](docs/screenshot.png)

It combines [Bases Visuals](https://github.com/gabrielbacha/obsidian-base-visuals) and [Bases Utilities](https://github.com/BagOfTips/Bases-Utilities), and adds a Japanese interface, full text wrapping, cell alignment and automatic row height. You do not need the original plugins. It extends Bases rather than replacing it, so your `.base` files and notes keep working as they are.

## Install

Needs Obsidian 1.13.0 or later.

1. Download `main.js`, `manifest.json` and `styles.css` from [Releases](https://github.com/cozy51/obsidian-bases-enhanced/releases).
2. Put them in `.obsidian/plugins/bases-enhanced/` in your vault.
3. Reload Obsidian and turn on **Bases Enhanced** under Settings → Community plugins.

With [BRAT](https://github.com/TfTHacker/obsidian42-brat), run "BRAT: Add a beta plugin for testing" and add `cozy51/obsidian-bases-enhanced`. Choose **Latest version**: a specific version is frozen and does not update.

To update, run the BRAT command that updates beta plugins, or turn on updates at startup in the BRAT settings.

## Use

A Base shown as a table gets two toolbar buttons, **Format** and **Layout**.

**Format** has three tabs: pill colors, conditional formatting (rules and color scales), and *Alignment and wrapping*. In the last one, first choose what to change: selected columns, all columns, or the number, text or list columns. You can reset columns or the whole view. The heading menu opens it for one column.

- **Wrap text**: default, one line, or full text
- **Wrap pill text**: the long text of one pill in full
- **Wrap pills**: the pills of a cell on several lines

**Layout** sets the row height (standard, fixed in pixels, or automatic), pagination (on or off, results per page, control position) and column widths. The page size is the view's own results limit. The controls are hidden when the results fit on one page.

**Column search**: click a heading, or choose *Search this column* in its menu. To sort with a click as in Obsidian, turn off *Search on heading click* in the settings.

**New button**: right-click it to assign a template or a command.

### Properties with choices

Give a property a list of choices, and a click on its value opens that list. Set it up in the heading menu of a column or in the settings.

- **Where it works**: table views (also embedded, in a canvas and in another window), the properties at the top of a note, and the file properties pane.
- **Choosing**: every choice is shown, whatever the value is now. Type to filter, or use the arrow keys and Enter. Esc or a click elsewhere cancels. The list stays open for list properties with multiple values.
- **Scope**: the whole vault or one folder, with or without its subfolders. The same property can have other choices in other folders, also within one table. The deepest folder wins; in the same folder, the one without subfolders wins; the whole vault comes last. A renamed folder keeps its choices.
- **Options**: allow other values, allow an empty value, use it in note properties, edit as text with one option per line, import the values notes already have.
- **Single or multiple values**: right-click the heading of a list property and choose *Selection: single value*, or use *Selection* in the form. The default is multiple values, as before.
  - With a single value, a choice replaces the one before and closes the list; *Clear value* or the × of the pill removes it. The value is still saved as a list, with one item, and colors stay.
  - The setting belongs to the property, in every Base and folder.
  - If the property has no choices yet, the values in use become its choices. They are removed again when you go back to multiple values, unless you edited them. A new value that you type is added to the choices.
  - If notes have several values, you choose which one each note keeps. Notes set to *Choose later* are not changed. The old values are saved in `backups/`, in `property-values.json`.
  - Pasting, source mode and note properties with *Use in note properties* turned off are not limited to one value.
- **Values** are saved as ordinary properties, and numbers stay numbers. Removing a choice does not change notes, and a value that is not a choice is kept. For colors, use conditional formatting.

Cells without choices, and all cells once the feature is off, use Obsidian's own editing.

### Settings

Every feature can be turned off in the settings. The language follows Obsidian.

## Where settings are saved

| Settings | Saved in |
| --- | --- |
| Alignment, wrapping, row height, pagination | `basesEnhanced` in each view of the `.base` file |
| Colors, rules, wrap pills | `basesStudio` in the `.base` file, the format of Bases Visuals |
| Features on or off, New button actions, choices of properties, single or multiple values | the plugin's `data.json` |

Keys the plugin does not know are kept, and settings saved by a newer version are never overwritten. Column searches and the current page are not saved.

## Moving from the original plugins

Under *Settings migration*, choose **Take over**, then turn the original plugins off.

- A backup is written to `.obsidian/plugins/bases-enhanced/backups/` first. If that fails, nothing is migrated.
- The original settings files are neither changed nor deleted.
- Running it again changes nothing. What you set in Bases Enhanced is kept.
- Colors and rules in `.base` files work without migration.
- Colors and rules in the *global* settings of Bases Visuals do not reach tables by themselves (nor do they in Bases Visuals 0.21.0). To use them, turn Bases Visuals off and select **Choose Bases**. Each chosen `.base` file is backed up and gets what it lacks for the columns it uses. Nothing it has is replaced, and rules that would hide a rule of a view are left out. Bases in code blocks are not included.

### Choices of Custom Selectors

To take over the choices of [Custom Selectors](https://github.com/hodie/obsidian-custom-selectors), select the properties and a scope under *Settings migration*, then turn that plugin off. A backup is made first, its settings and your notes are not changed, and choices you already have for the same scope are kept. Its option to use the first value as the default is not taken over. Names no longer need `selector.` in front; names that have it are taken over as they are.

While an original plugin is on, the same features of Bases Enhanced wait, and you are told so.

## Limits

- Choices are not available in cards, lists and other views that are not tables.
- The properties of a note shown inside another note, in a hover preview or on a canvas use Obsidian's own editing.
- Only the list is limited to the choices. Pasting, the Delete key and source mode are not.
- When a value is saved, Obsidian may write other properties in another YAML style, such as `{a: 1}` on several lines. Their values stay the same.
- Alignment, wrapping and row height are for table views. Pagination and column search also act on the results of other views.
- Row height and pagination rely on parts of Obsidian that are not public. If a version lacks them, only that feature stops, and the standard display is used.
- With automatic height, rows not shown yet are estimated, so the scrollbar can change length a little.

What was tested is listed in [docs/testing.md](docs/testing.md) (Japanese).

## Development

```bash
npm ci
npm test
npm run lint
npm run build
```

`main.js` is kept in the repository. After a change in `src/`, run `npm run build` and commit it too; CI fails when it does not match the source.

BRAT updates only when the version in Releases goes up, so raise it in the same pull request as a change to the plugin: run `npm version <version> --no-git-tag-version` and describe the change under `## <version>` in `CHANGELOG.md`. When it reaches `main`, GitHub Actions tests, builds, creates the tag and publishes the three files. CI fails when `main.js` or `styles.css` changes under a version that is already released.

## License

[MIT License](LICENSE). Based on Bases Visuals (© 2026 Gabriel, MIT) and Bases Utilities (© 2026 Bag of Tips, MIT). Properties with choices are written for this plugin and contain no code of Custom Selectors. Full texts, including the bundled libraries, are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
