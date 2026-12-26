import { MONTHS } from './scheme';

/** Holidays that fall on the same day every year. */
const FIXED: Record<string, string> = {
	'01-26': 'Republic Day',
	'04-14': 'Ambedkar Jayanti',
	'08-15': 'Independence Day',
	'10-02': 'Gandhi Jayanti',
	'12-25': 'Christmas'
};

/**
 * Public holidays that move, from Google's "Holidays in India" calendar, which ends in 2031.
 * Eid, Muharram and Milad-un-Nabi follow the moon, so future ones can shift by a day.
 */
const MOVING: Record<number, Record<string, string>> = {
	2021: {
		'03-11': 'Maha Shivaratri',
		'03-29': 'Holi',
		'04-02': 'Good Friday',
		'04-21': 'Rama Navami',
		'04-25': 'Mahavir Jayanti',
		'05-14': 'Eid al-Fitr',
		'05-26': 'Buddha Purnima',
		'07-21': 'Eid al-Adha',
		'08-20': 'Muharram',
		'08-30': 'Janmashtami',
		'10-15': 'Dussehra',
		'10-19': 'Milad-un-Nabi',
		'11-04': 'Diwali',
		'11-19': 'Guru Nanak Jayanti'
	},
	2022: {
		'03-01': 'Maha Shivaratri',
		'03-18': 'Holi',
		'04-14': 'Mahavir Jayanti',
		'04-15': 'Good Friday',
		'05-03': 'Eid al-Fitr',
		'05-16': 'Buddha Purnima',
		'07-10': 'Eid al-Adha',
		'08-09': 'Muharram',
		'08-19': 'Janmashtami',
		'10-05': 'Dussehra',
		'10-09': 'Milad-un-Nabi',
		'10-24': 'Diwali',
		'11-08': 'Guru Nanak Jayanti'
	},
	2023: {
		'03-08': 'Holi',
		'03-30': 'Rama Navami',
		'04-04': 'Mahavir Jayanti',
		'04-07': 'Good Friday',
		'04-22': 'Eid al-Fitr',
		'05-05': 'Buddha Purnima',
		'06-29': 'Eid al-Adha',
		'07-29': 'Muharram',
		'09-07': 'Janmashtami',
		'09-28': 'Milad-un-Nabi',
		'10-24': 'Dussehra',
		'11-12': 'Diwali',
		'11-27': 'Guru Nanak Jayanti'
	},
	2024: {
		'03-25': 'Holi',
		'03-29': 'Good Friday',
		'04-11': 'Eid al-Fitr',
		'04-17': 'Rama Navami',
		'04-21': 'Mahavir Jayanti',
		'05-23': 'Buddha Purnima',
		'06-17': 'Eid al-Adha',
		'07-17': 'Muharram',
		'08-26': 'Janmashtami',
		'09-16': 'Milad-un-Nabi',
		'10-12': 'Dussehra',
		'10-31': 'Diwali',
		'11-15': 'Guru Nanak Jayanti'
	},
	2025: {
		'02-26': 'Maha Shivaratri',
		'03-14': 'Holi',
		'03-31': 'Eid al-Fitr',
		'04-10': 'Mahavir Jayanti',
		'04-18': 'Good Friday',
		'05-12': 'Buddha Purnima',
		'06-07': 'Eid al-Adha',
		'07-06': 'Muharram',
		'08-16': 'Janmashtami',
		'09-05': 'Milad-un-Nabi',
		'10-02': 'Dussehra',
		'10-20': 'Diwali',
		'11-05': 'Guru Nanak Jayanti'
	},
	2026: {
		'03-04': 'Holi',
		'03-21': 'Eid al-Fitr',
		'03-26': 'Rama Navami',
		'03-31': 'Mahavir Jayanti',
		'04-03': 'Good Friday',
		'05-01': 'Buddha Purnima',
		'05-28': 'Eid al-Adha',
		'06-26': 'Muharram',
		'08-26': 'Milad-un-Nabi',
		'09-04': 'Janmashtami',
		'10-20': 'Dussehra',
		'11-08': 'Diwali',
		'11-24': 'Guru Nanak Jayanti'
	},
	2027: {
		'03-10': 'Eid al-Fitr',
		'03-22': 'Holi',
		'03-26': 'Good Friday',
		'04-15': 'Rama Navami',
		'04-19': 'Mahavir Jayanti',
		'05-17': 'Eid al-Adha',
		'05-20': 'Buddha Purnima',
		'06-16': 'Muharram',
		'08-15': 'Milad-un-Nabi',
		'08-25': 'Janmashtami',
		'10-09': 'Dussehra',
		'10-29': 'Diwali',
		'11-14': 'Guru Nanak Jayanti'
	},
	2028: {
		'02-23': 'Maha Shivaratri',
		'02-27': 'Eid al-Fitr',
		'03-11': 'Holi',
		'04-03': 'Rama Navami',
		'04-07': 'Mahavir Jayanti',
		'04-14': 'Good Friday',
		'05-06': 'Eid al-Adha',
		'06-04': 'Muharram',
		'08-13': 'Janmashtami',
		'09-27': 'Dussehra',
		'10-17': 'Diwali'
	},
	2029: {
		'02-11': 'Maha Shivaratri',
		'02-15': 'Eid al-Fitr',
		'03-01': 'Holi',
		'03-30': 'Good Friday',
		'04-22': 'Rama Navami',
		'04-25': 'Eid al-Adha',
		'04-26': 'Mahavir Jayanti',
		'05-25': 'Muharram',
		'09-01': 'Janmashtami',
		'10-16': 'Dussehra',
		'11-05': 'Diwali'
	},
	2030: {
		'02-05': 'Eid al-Fitr',
		'03-02': 'Maha Shivaratri',
		'03-20': 'Holi',
		'04-12': 'Rama Navami',
		'04-14': 'Eid al-Adha',
		'04-16': 'Mahavir Jayanti',
		'04-19': 'Good Friday',
		'05-14': 'Muharram',
		'08-21': 'Janmashtami',
		'10-06': 'Dussehra',
		'10-26': 'Diwali'
	},
	2031: {
		'01-25': 'Eid al-Fitr',
		'02-20': 'Maha Shivaratri',
		'03-09': 'Holi',
		'04-01': 'Rama Navami',
		'04-03': 'Eid al-Adha',
		'04-11': 'Good Friday',
		'05-03': 'Muharram',
		'08-10': 'Janmashtami',
		'10-25': 'Dussehra',
		'11-14': 'Diwali'
	}
};

export interface ExamDay {
	year: number | null;
	month: number | null;
	date: number | null;
}

/** Why an exam on this day is unlikely, or null. Exams are not held on Sundays and public holidays. */
export function dateWarning({ year, month, date }: ExamDay): string | null {
	if (!year || !month || !date) return null;
	const day = new Date(Date.UTC(year, month - 1, date));
	// A day that doesn't exist, such as 31 June, rolls over to the next month. The form reports that itself.
	if (day.getUTCMonth() !== month - 1) return null;
	const key = day.toISOString().slice(5, 10);
	const holiday = FIXED[key] ?? MOVING[year]?.[key];
	const name = `${date} ${MONTHS[month - 1].replace(/^./, (c) => c.toUpperCase())} ${year}`;
	if (holiday) return `${name} is a public holiday (${holiday}).`;
	return day.getUTCDay() === 0 ? `${name} is a Sunday.` : null;
}
