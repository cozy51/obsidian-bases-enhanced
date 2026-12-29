const LONG = '設備の停止により後工程へ部品が供給されず、生産計画に対して大幅な遅延が発生する可能性があるため、代替手段の確保と早期検知の仕組みが必要です。';
const TAGS = ['重要管理特性に該当する工程内で確認が必要な項目', '安全', '設計変更の影響を受ける可能性がある部品', '量産'];

export function notes(count, folder = 'fmea') {
	const files = {};
	for (let index = 1; index <= count; index += 1) {
		const name = String(index).padStart(4, '0');
		files[`${folder}/${name}.md`] = [
			'---',
			`故障モード: ${index % 3 === 0 ? '短い説明' : `${index}番 ${LONG.repeat(1 + index % 2)}`}`,
			'分類:', ...TAGS.slice(0, 1 + index % 4).map((tag) => `  - ${tag}`),
			`SEV: ${1 + index % 10}`, `OCC: ${1 + (index * 3) % 10}`, `DET: ${1 + (index * 7) % 10}`,
			`状態: ${['未着手', '対応中', '完了'][index % 3]}`,
			'---', '', '',
		].join('\n');
	}
	return files;
}

export function base({ folder = 'fmea', view = '', views = '', limit = '', root = '' } = {}) {
	return `filters:
  and:
    - file.inFolder("${folder}")
formulas:
  RPN: SEV * OCC * DET
custom_root:
  keep: このまま
${root}views:
  - type: table
    name: 一覧
    order: [file.name, 故障モード, 分類, SEV, OCC, DET, formula.RPN, 状態]
    columnSize:
      note.故障モード: 260
      note.分類: 200
    custom_view: 残す
${limit}${view}${views}`;
}

const note = (properties) => `---\n${properties}\n---\n\n本文\n`;
const table = (filter, extra = '') => `filters: ${filter}
basesStudio:
  version: 1
  properties: {}
  rules:
    - {id: mail, name: SRC, enabled: true, propertyId: note.category, operator: equals, operand: SRC系, target: cell, color: {kind: preset, name: green}}
views:
  - type: table
    name: 一覧
    order: [file.name, category, 重要度, 担当, 工程, メモ]
    sort:
      - {property: file.name, direction: ASC}
${extra}`;

/** Notes of several folders that use the same property names. */
export function selectFiles() {
	return {
		'Mail/m1.md': note('category: HU300系\n担当: 佐藤\nメモ: "10"\n日付: 2026-01-02\n未知:\n  a: 1'),
		'Mail/m2.md': note('category: HU300系\n担当: 佐藤'),
		'Mail/m3.md': note('category: その他'),
		'Mail/m4.md': note('category: その他'),
		'Tasks/t1.md': note('category: 設計\n担当: 鈴木\n工程:\n  - 特注\n  - 組立'),
		'Tasks/sub/t2.md': note('category: 旧分類'),
		'Other/x1.md': note('category: 共通A'),
		'FMEA/f1.md': note('重要度: 5'),
		'FMEA/f2.md': note('重要度: 2'),
		'全体.base': table('\'file.ext == "md" && file.name != "埋め込み"\''),
		'Mail.base': table('file.inFolder("Mail")'),
		'Tasks.base': table('file.inFolder("Tasks")'),
		'併用.base': table('file.inFolder("Mail")', `    limit: 2
    columnSize: {note.category: 160}
    basesEnhanced:
      version: 1
      rowHeight: {mode: auto}
      pagination: {enabled: true}
      columns:
        note.category: {textWrap: wrap, align: center, valign: middle}
`).replace('direction: ASC', 'direction: DESC'),
		'埋め込み.md': '前\n\n![[Mail.base]]\n\n後\n',
	};
}

const choicesOf = (id, property, folder, options, more = {}) => ({ id, property, folder, subfolders: true, options, allowOther: false, allowEmpty: true, inProperties: true, ...more });
export const selectData = { version: 1, enhanced: { selectProperties: [
	choicesOf('a', 'category', null, ['共通A', '共通B']),
	choicesOf('b', 'category', 'Mail', ['SRC系', 'HU300系', 'DX・IT・AI', 'その他']),
	choicesOf('c', 'category', 'Tasks', ['設計', '調査', '確認']),
	choicesOf('d', '重要度', 'FMEA', ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']),
	choicesOf('e', '担当', null, ['佐藤', '鈴木'], { allowOther: true, inProperties: false }),
	choicesOf('f', '工程', null, ['組立', '検査']),
] } };

/** A list property with colours, used in two Bases; two notes have several values. */
export function modeFiles() {
	const files = {};
	const list = (name, values) => `${name}:\n${values.map((value) => `  - ${value}`).join('\n')}`;
	const add = (name, status, owners) => { files[`作業/${name}.md`] = note(`${list('状態', status)}\n${list('担当者', owners)}\nメモ: 変更しない`); };
	add('w1', ['進行中'], ['佐藤']);
	add('w2', ['進行中', '完了'], ['佐藤', '鈴木']);
	add('w3', ['未着手', '保留'], ['鈴木']);
	add('w4', ['完了'], ['佐藤']);
	for (let index = 1; index <= 120; index += 1) files[`大量/n${index}.md`] = note(list('区分', ['A', 'B', 'C']));
	const work = (view = '') => `filters: file.inFolder("作業")
basesStudio:
  version: 1
  properties:
    note.状態:
      options:
        - {value: 進行中, color: blue}
        - {value: 完了, color: green}
        - {value: 未着手, color: red}
views:
  - type: table
    name: 一覧
    order: [file.name, 状態, 担当者, メモ]
${view}`;
	files['作業.base'] = work('    sort:\n      - {property: file.name, direction: ASC}\n');
	files['作業2.base'] = work('    sort:\n      - {property: note.状態, direction: ASC}\n');
	files['分類.base'] = work('    groupBy: {property: note.状態, direction: ASC}\n    filters: 状態.contains("完了")\n');
	return files;
}
