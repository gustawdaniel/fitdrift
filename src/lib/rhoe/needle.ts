/**
 * Drganie wskazówki: -1..1 to cały zakres niepewności, 0 to zapisana wartość.
 * Cel błądzi losowymi krokami, częściej w górę, i odbija się od końca zakresu jak obrotomierz na odcięciu.
 * Wskazówka goni go na słabo tłumionej sprężynie, więc lekko przestrzeliwuje.
 */
const UP = 0.53; // szansa, że krok idzie w górę
const STEP = 0.26; // największy krok
const SPRING = 15; // rad/s, ok. 2,4 drgnięcia na sekundę
const DAMPING = 0.32;
const SUB = 1 / 120;

export function createNeedle(random: () => number = Math.random) {
	let aim = 0;
	let wait = 0;
	let x = 0;
	let v = 0;
	return (dt: number) => {
		for (let left = dt; left > 1e-6; left -= SUB) {
			const h = Math.min(SUB, left);
			wait -= h;
			if (wait <= 0) {
				wait = 0.07 + random() * 0.25;
				aim += (random() < UP ? 1 : -1) * random() * STEP;
				if (aim > 1) aim = 2 - aim;
				if (aim < -1) aim = -2 - aim;
			}
			v += (SPRING * SPRING * (aim - x) - 2 * DAMPING * SPRING * v) * h;
			x += v * h;
			// zakres jest twardy: wskazówka nigdy nie pokazuje więcej, niż wynika z niepewności
			if (Math.abs(x) > 1) {
				x = Math.sign(x);
				v *= -0.3;
			}
		}
		return x;
	};
}
