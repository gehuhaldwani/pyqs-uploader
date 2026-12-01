<script lang="ts" module>
	export type DoodleName = 'papers' | 'star' | 'pin' | 'arrow' | 'squiggle' | 'pencil' | 'eraser';
</script>

<script lang="ts">
	// Hand-drawn whiteboard illustrations, ported from the PYQ site's Doodle.astro so both apps
	// share the same drawings. Lines use currentColor and fills use the sticky-note tokens.
	import type { SVGAttributes } from 'svelte/elements';

	interface Props extends SVGAttributes<SVGSVGElement> {
		name: DoodleName;
		/** Describes the drawing for screen readers. Without it the doodle is decorative. */
		label?: string;
	}

	let { name, label, ...rest }: Props = $props();

	const viewBoxes: Record<DoodleName, string> = {
		papers: '0 0 120 120',
		star: '0 0 48 48',
		pin: '0 0 32 32',
		arrow: '0 0 120 60',
		squiggle: '0 0 160 20',
		pencil: '0 0 80 80',
		eraser: '0 0 320 220'
	};
</script>

<svg
	xmlns="http://www.w3.org/2000/svg"
	viewBox={viewBoxes[name]}
	fill="none"
	stroke="currentColor"
	stroke-width="2.5"
	stroke-linecap="round"
	stroke-linejoin="round"
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
	{...rest}
>
	{#if name === 'papers'}
		<path d="M30 22l60-6 6 84-60 6z" fill="var(--sticky-lavender)" />
		<path d="M22 28h62v86H22z" fill="var(--card)" />
		<path d="M34 46h38M34 60h30M34 74h38M34 88h22" />
		<path d="M72 96l6 6 12-14" stroke="var(--support)" stroke-width="3.5" />
	{:else if name === 'star'}
		<path d="M24 4l6 13 14 2-10 10 2 14-12-7-12 7 2-14L4 19l14-2z" fill="#ffd02f" stroke="#1c1c1e" />
	{:else if name === 'pin'}
		<circle cx="16" cy="12" r="8" fill="#ff6b6b" stroke="#1c1c1e" stroke-width="2" />
		<path d="M16 20v9" stroke="#1c1c1e" stroke-width="2" />
		<circle cx="13" cy="9" r="2" fill="#fff" stroke="none" />
	{:else if name === 'arrow'}
		<path d="M6 40c26-30 64-36 100-14" />
		<path d="M92 14l14 12-17 6" />
	{:else if name === 'squiggle'}
		<path d="M4 12c12-10 20 8 32 0s20-10 32 0 20 8 32 0 20-10 32 0 16 6 22 2" />
	{:else if name === 'pencil'}
		<path d="M14 66l44-44 10 10-44 44-16 4z" fill="var(--sticky-orange)" />
		<path d="M50 30l10 10M14 66l10 10M10 74l4 4" />
		<path d="M58 22l6-6c3-3 7-3 10 0s3 7 0 10l-6 6" fill="var(--sticky-coral)" />
	{:else if name === 'eraser'}
		<path d="M24 30c90-6 180-5 272-1 4 52 4 110 0 162-92 4-182 4-272 0-4-54-4-108 0-161Z" fill="var(--card)" />
		<path d="M70 90c20-10 40 10 60 0s40-10 60 0M80 130c30-6 60 4 90-2" stroke-dasharray="2 10" opacity="0.5" />
		<g transform="rotate(-18 220 120)">
			<rect x="180" y="96" width="96" height="44" rx="10" fill="var(--sticky-blue)" />
			<path d="M180 124h96" />
		</g>
		<text x="62" y="178" font-family="var(--font-excalifont), cursive" font-size="34" fill="currentColor" stroke="none">
			404?!
		</text>
	{/if}
</svg>
