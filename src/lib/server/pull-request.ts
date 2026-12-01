import { EXAM_TYPE_LABELS, MONTHS } from '#lib/pyq/scheme.js';
import type { PyqFields } from '#lib/pyq/schema.js';

/** Inline-code a user-supplied value safely: no backticks, newlines or runaway length. */
function code(value: unknown): string {
	const text = String(value ?? '')
		.replace(/[`\r\n]+/g, ' ')
		.trim()
		.slice(0, 120);
	return text ? `\`${text}\`` : '—';
}

export interface PullRequestText {
	title: string;
	body: string;
	commitMessage: string;
}

export function buildPullRequest(
	data: PyqFields,
	filename: string,
	originalName: string
): PullRequestText {
	const path = `${data.folder}/${filename}`;
	const subjects = data.subjects
		.map((s) => code(s.specialization ? `${s.code} (${s.specialization})` : s.code))
		.join(', ');
	const exam = [EXAM_TYPE_LABELS[data.type], data.no, data.back ? '(back)' : null]
		.filter((p) => p !== null)
		.join(' ');
	const date = [data.date, data.month ? MONTHS[data.month - 1] : null, data.year]
		.filter((p) => p !== null)
		.join(' ');
	const { name, course, batch } = data.contributor;
	const credited = Boolean(name || course || batch);

	const body = `This is an automatically generated PR that adds a question paper.

- File: ${code(filename)}
- Folder: ${code(data.folder)}
- Original file name: ${code(originalName)}
- Size: ${(data.file.size / 1024 / 1024).toFixed(2)} MB

> [!NOTE]
> Created by the [PYQ Uploader](https://github.com/mglsj/pyqs-uploader). Check the PDF before merging.
${data.allowDuplicate ? '\n> [!WARNING]\n> A file with this name already exists. The uploader chose to replace it.\n' : ''}
### Details

| Field | Value |
| --- | --- |
| Subjects | ${subjects} |
| Exam | ${code(exam)} |
| Date | ${code(date)} |
| Set | ${code(data.set)} |

### Contributor

${
	credited
		? `- Name: ${code(name)}\n- Course: ${code(course)}\n- Batch: ${code(batch)}`
		: '_Not credited._'
}
`;

	return {
		title: `[PYQ Uploader] ${path}`,
		body,
		commitMessage: `[PYQ Uploader] Add ${path}`
	};
}
