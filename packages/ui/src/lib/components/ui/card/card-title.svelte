<script lang="ts">
	import { cn, type WithElementRef } from "#lib/utils.js";
	import type { HTMLAttributes } from "svelte/elements";

	let {
		ref = $bindable(null),
		class: className,
		children,
		tag = "div",
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLElement>> & {
		/** A heading, when the title names a part of the page. */
		tag?: "div" | "h1" | "h2" | "h3";
	} = $props();
</script>

<svelte:element
	this={tag}
	bind:this={ref}
	data-slot="card-title"
	class={cn("text-xl leading-tight font-extrabold tracking-tight group-data-[size=sm]/card:text-sm", className)}
	{...restProps}
>
	{@render children?.()}
</svelte:element>
