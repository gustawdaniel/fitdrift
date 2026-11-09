<script lang="ts">
	/** Ikona kalorii: płomień w motywie klasycznym, serduszko w różowym. */
	import { page } from '$app/state';
	import Flame from '@lucide/svelte/icons/flame';
	import Heart from '@lucide/svelte/icons/heart';

	let { size = 24, strokeWidth = 2, class: cls = '' }: { size?: number; strokeWidth?: number; class?: string } = $props();
	const Icon = $derived(page.data.theme === 'pink' ? Heart : Flame);
</script>

<Icon {size} {strokeWidth} class={cls} />
