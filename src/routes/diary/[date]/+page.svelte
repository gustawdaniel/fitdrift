<script lang="ts">
	import Day from '../../../lib/rhoe/Day.svelte';
	let { data } = $props();
</script>

<svelte:head><title>FitDrift — {data.date}</title></svelte:head>
<Day {data} />
