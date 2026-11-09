<script lang="ts">
	/** Logo aplikacji: sałatka w motywie klasycznym, serduszko w różowym. */
	import { page } from '$app/state';
	import Salad from '@lucide/svelte/icons/salad';
	import Heart from '@lucide/svelte/icons/heart';

	let { size = 24, strokeWidth = 2 }: { size?: number; strokeWidth?: number } = $props();
	const Icon = $derived(page.data.theme === 'pink' ? Heart : Salad);
</script>

<Icon {size} {strokeWidth} />
