import type { PaperDetails } from '@pyqs/core/naming/details';
import { EXAM_TYPE_LABELS, MONTHS } from '@pyqs/core/naming/scheme';

export const monthName = (month: number) => MONTHS[month - 1].replace(/^./, (c) => c.toUpperCase());

export function subjectsText(details: PaperDetails): string {
	return details.subjects.map((s) => `${s.code.toUpperCase()}${s.specialization ? ` ${s.specialization}` : ''}`).join(', ');
}

export function examText(details: PaperDetails): string {
	return [details.type ? EXAM_TYPE_LABELS[details.type] : 'Exam unknown', details.no, details.back ? '(back)' : null].filter(Boolean).join(' ');
}

export function dateText(details: PaperDetails): string {
	return [details.date, details.month ? monthName(details.month) : null, details.year ?? 'Year unknown'].filter(Boolean).join(' ');
}

export function sizeText(bytes: number | null): string {
	if (bytes === null) return '';
	return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function agoText(seconds: number, now = Date.now() / 1000): string {
	const minutes = Math.round((now - seconds) / 60);
	if (minutes < 1) return 'just now';
	if (minutes < 60) return `${minutes} min ago`;
	const hours = Math.round(minutes / 60);
	if (hours < 24) return `${hours} h ago`;
	const days = Math.round(hours / 24);
	return `${days} day${days === 1 ? '' : 's'} ago`;
}

export const SOURCE_LABELS = { upload: 'Upload', github_pr: 'Pull request', drive: 'Library' } as const;
