import type { ReviewLevel } from './db';

/** Czy szacunek zapisany w tle oznaczyć do sprawdzenia. Oznaczenie niczego nie blokuje: wpis liczy się od razu. */
export function needsReview(level: ReviewLevel, confidence: string | undefined): boolean {
	if (level === 'never') return false;
	if (level === 'always') return true;
	return confidence === 'low' || (level === 'medium' && confidence !== 'high');
}
