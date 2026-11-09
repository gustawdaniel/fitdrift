<script lang="ts">
	/** Ikona źródła wpisu (zdjęcie / opis AI / kod kreskowy / wyszukiwarka) z kropką pewności AI. */
	import Camera from '@lucide/svelte/icons/camera';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import ScanBarcode from '@lucide/svelte/icons/scan-barcode';
	import Search from '@lucide/svelte/icons/search';
	import Utensils from '@lucide/svelte/icons/utensils';
	import Bot from '@lucide/svelte/icons/bot';

	let { source, confidence, size = 15 }: { source?: string | null; confidence?: string | null; size?: number } = $props();

	const ICONS = { photo: Camera, text: Sparkles, barcode: ScanBarcode, search: Search, mcp: Bot } as const;
	const TITLES: Record<string, string> = {
		photo: 'Ze zdjęcia (AI)',
		text: 'Z opisu (AI)',
		barcode: 'Kod kreskowy',
		search: 'Z wyszukiwarki',
		mcp: 'Przez agenta AI'
	};
	const CONF: Record<string, string> = { high: 'pewne', medium: 'szacunek', low: 'niepewne' };
	const Icon = $derived(source && source in ICONS ? ICONS[source as keyof typeof ICONS] : Utensils);
	const title = $derived(
		[TITLES[source ?? ''] ?? 'Wpis', confidence ? CONF[confidence] : null].filter(Boolean).join(' · ')
	);
</script>

<span class="src {confidence ?? ''}" {title} aria-label={title}>
	<Icon {size} strokeWidth={2} />
	{#if confidence}<i></i>{/if}
</span>

<style>
	.src { position: relative; flex: none; width: 1.9rem; height: 1.9rem; border-radius: 50%; display: grid; place-items: center; background: var(--bg); color: var(--text-2); }
	i { position: absolute; right: 0; bottom: 0; width: 8px; height: 8px; border-radius: 50%; background: var(--text-3); box-shadow: 0 0 0 2px var(--surface-2); }
	.high i { background: var(--good); }
	.low i { background: var(--bad); }
</style>
