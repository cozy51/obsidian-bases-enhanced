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
