<script lang="ts">
	import { CATALOG_SERVER_FIELD_IDS } from '$lib/constants';
	import { m } from '$lib/i18n';
	import Loading from '$lib/icons/Loading.svelte';
	import {
		AdminService,
		type MCPAllowedSecretBindingTarget,
		type MCPTunnel,
		type ObotHeader
	} from '$lib/services';
	import type {
		LegacyRemoteCatalogConfigAdmin,
		RemoteCatalogConfigAdmin,
		RemoteRuntimeConfigAdmin
	} from '$lib/services/admin/types';
	import { hasSecretBinding } from '$lib/services/user/mcp';
	import { version } from '$lib/stores';
	import InfoTooltip from '../InfoTooltip.svelte';
	import Select from '../Select.svelte';
	import Toggle from '../Toggle.svelte';
	import IconButton from '../primitives/IconButton.svelte';
	import Label from './CatalogFormLabel.svelte';
	import CustomConfigurationOptions from './CustomConfigurationOptions.svelte';
	import InjectObotHeaders from './InjectObotHeaders.svelte';
	import LocalhostCallbackForm from './LocalhostCallbackForm.svelte';
	import SecretBindingPicker from './SecretBindingPicker.svelte';
	import { Plus, Trash2, Info, Settings, TriangleAlert } from '@lucide/svelte';
	import { untrack, type Snippet } from 'svelte';
	import { fade, slide } from 'svelte/transition';
	import { twMerge } from 'tailwind-merge';

	const scopeFieldId = $props.id();

	interface Props {
		config: LegacyRemoteCatalogConfigAdmin | RemoteRuntimeConfigAdmin;
		variant?: 'catalog' | 'server';
		readonly?: boolean;
		showRequired?: Record<string, boolean>;
		showInvalid?: Record<string, boolean>;
		onFieldChange?: (field: string) => void;
		isNewEntry?: boolean;
		onConfigureOAuth?: () => void;
		canConfigureOAuthCredentials?: boolean;
		disableStaticOAuth?: boolean;
		advertisedScopes?: unknown;
		canQueryScopes?: boolean;
		disableHostnameOption?: boolean;
		secretBindingTargets?: MCPAllowedSecretBindingTarget[];
		tunnels?: MCPTunnel[];
		tunnelsLoading?: boolean;
		hideHeaders?: boolean;
		injectObotHeaders?: ObotHeader[];
		children?: Snippet;
		afterHeaders?: Snippet;
	}
	let {
		config = $bindable(),
		variant = 'catalog',
		readonly,
		showRequired,
		showInvalid,
		onFieldChange,
		isNewEntry,
		onConfigureOAuth,
		canConfigureOAuthCredentials = true,
		canQueryScopes = false,
		advertisedScopes,
		disableStaticOAuth,
		disableHostnameOption,
		secretBindingTargets,
		tunnels,
		tunnelsLoading = false,
		hideHeaders = false,
		injectObotHeaders = $bindable(),
		children,
		afterHeaders
	}: Props = $props();

	let cachedOptions = $derived(
		Array.isArray(advertisedScopes)
			? [...new Set(advertisedScopes.filter((scope): scope is string => typeof scope === 'string'))]
			: []
	);

	// Keep configured advanced settings visible when editing.
	let showAdvanced = $state(
		untrack(() =>
			Boolean(
				injectObotHeaders?.length ||
				(config as RemoteCatalogConfigAdmin).hostname ||
				(config as RemoteCatalogConfigAdmin).urlTemplate ||
				((tunnels !== undefined || tunnelsLoading) &&
					(config as RemoteCatalogConfigAdmin).tunnelName) ||
				(config.headers && config.headers.length > 0) ||
				config.scopes?.length ||
				(config as RemoteCatalogConfigAdmin).staticOAuthRequired ||
				config.localhostCallbackEnabled
			)
		)
	);

	let selectedType = $state<'fixedURL' | 'hostname' | 'urlTemplate'>(
		(config as RemoteCatalogConfigAdmin).urlTemplate &&
			(config as RemoteCatalogConfigAdmin).urlTemplate!.length > 0
			? 'urlTemplate'
			: (config as RemoteCatalogConfigAdmin).hostname &&
				  (config as RemoteCatalogConfigAdmin).hostname!.length > 0
				? 'hostname'
				: 'fixedURL'
	);

	let queryURL = $derived(
		variant === 'server'
			? (config as RemoteRuntimeConfigAdmin).url?.trim()
			: selectedType === 'fixedURL'
				? (config as RemoteCatalogConfigAdmin).fixedURL?.trim()
				: ''
	);
	let queryTarget = $derived(JSON.stringify([queryURL, config.tunnelName]));
	const originalTarget = untrack(() => queryTarget);
	let loadingScopes = $state(false);
	let fetchedScopes = $state<string[]>();
	let scopeError = $state('');
	let scopeOptions = $derived(
		fetchedScopes ?? (queryTarget === originalTarget ? cachedOptions : [])
	);
	let savedOptions = $state<string[]>([]);
	let checkedScopes = $state<string[]>([]);
	let customRows = $state([{ value: '' }]);
	let visibleScopes = $derived([...new Set([...scopeOptions, ...savedOptions, ...checkedScopes])]);

	function updateScopes() {
		const custom = customRows.flatMap((row) => row.value.trim().split(/\s+/).filter(Boolean));
		config.scopes = [...new Set([...checkedScopes, ...custom])];
	}

	function toggleScope(scope: string, selected: boolean) {
		if (selected) {
			checkedScopes = [...new Set([...checkedScopes, scope])];
		} else {
			checkedScopes = checkedScopes.filter((value) => value !== scope);
			for (const row of customRows) {
				const tokens = row.value.trim().split(/\s+/);
				if (tokens.includes(scope)) row.value = tokens.filter((token) => token !== scope).join(' ');
			}
			customRows = customRows.filter((row) => row.value.trim());
			customRows.push({ value: '' });
		}
		updateScopes();
	}

	function editCustomScope(row: { value: string }, value: string) {
		row.value = value;
		if (customRows.at(-1)?.value.trim()) customRows.push({ value: '' });
		while (customRows.length > 1 && !customRows.at(-2)?.value.trim()) customRows.pop();
		updateScopes();
	}

	let request: AbortController | undefined;
	$effect(() => {
		void queryTarget;
		const currentConfig = config;
		const initialScopes = untrack(() => [...(currentConfig.scopes ?? [])]);
		savedOptions = initialScopes;
		checkedScopes = initialScopes;
		customRows = [{ value: '' }];
		fetchedScopes = undefined;
		scopeError = '';
		loadingScopes = false;
		return () => request?.abort();
	});

	async function queryScopes() {
		if (!queryURL || loadingScopes) return;
		const controller = new AbortController();
		request = controller;
		loadingScopes = true;
		scopeError = '';
		try {
			const scopes = await AdminService.queryRemoteOAuthScopes(
				queryURL,
				config.tunnelName,
				controller.signal
			);
			if (!controller.signal.aborted) fetchedScopes = scopes;
		} catch (error) {
			if (!controller.signal.aborted)
				scopeError = error instanceof Error ? error.message : m.mcps_oauth_query_failed();
		} finally {
			if (!controller.signal.aborted) loadingScopes = false;
		}
	}

	let tunnelOptions = $derived.by(() => {
		const options = (tunnels ?? []).map((tunnel) => ({
			id: tunnel.id,
			label: tunnel.manifest.displayName?.trim() || tunnel.id
		}));
		const selectedTunnel = (config as RemoteCatalogConfigAdmin).tunnelName;

		if (selectedTunnel && !options.some((option) => option.id === selectedTunnel)) {
			options.push({ id: selectedTunnel, label: selectedTunnel });
		}

		return options;
	});

	function usesSecretBindingSource(field: {
		secretBinding?: unknown;
		secretBindingSource?: string;
	}) {
		return Boolean(field.secretBinding) || field.secretBindingSource === 'secret';
	}
</script>

{#snippet remoteHeaders(showUrlTemplateHelp: boolean)}
	<div id={CATALOG_SERVER_FIELD_IDS.remoteHeaders} class="flex w-full flex-col gap-8" in:slide>
		<div
			class="dark:bg-base-200 dark:border-base-400 bg-base-100 flex flex-col gap-4 rounded-lg border border-transparent p-4 shadow-sm"
		>
			<h4 class="text-sm font-semibold">{m.mcps_servers_headers()}</h4>
			<p class="text-muted-content text-xs font-light">
				{#if showUrlTemplateHelp}
					{m.mcps_catalog_remote_remote_headers_description_template()}
				{:else}
					{m.mcps_catalog_remote_remote_headers_description()}
				{/if}
			</p>
			{#if config.headers}
				{#each config.headers as header, i (i)}
					{@const missingKey = showRequired?.headers && !header.key.trim()}
					{#if secretBindingTargets !== undefined || !hasSecretBinding(header)}
						<div
							class="dark:border-base-400 bg-base-300 flex w-full items-center gap-4 rounded-lg border border-transparent p-4"
						>
							<div class="flex w-full flex-col gap-4">
								<div class="flex w-full flex-col gap-1">
									<Label
										title={m.mcps_field_key()}
										forInput={`header-key-${i}`}
										required
										showError={missingKey}
									/>
									<input
										id={`header-key-${i}`}
										class="text-input-filled bg-base-100 w-full shadow-none"
										class:error={missingKey}
										aria-invalid={missingKey}
										bind:value={config.headers[i].key}
										placeholder={m.mcps_example({ example: 'CUSTOM_HEADER_KEY' })}
										disabled={readonly}
									/>
								</div>
								<div class="flex w-full flex-col gap-1">
									{#if variant === 'catalog'}
										<label for={`header-value-type-${i}`} class="text-sm font-light"
											>{m.core_col_value()}</label
										>
										<Select
											classes={{
												root: 'flex grow'
											}}
											options={[
												{ label: m.mcps_fieldset_static(), id: 'static' },
												{ label: m.mcps_fieldset_user_supplied(), id: 'user_supplied' },
												{ label: m.mcps_options_title(), id: 'options' }
											]}
											selected={config.headers[i].options
												? 'options'
												: config.headers[i].required
													? 'user_supplied'
													: 'static'}
											onSelect={(option) => {
												if (!config.headers?.[i]) return;
												if (option.id === 'user_supplied') {
													config.headers[i].required = true;
												} else {
													config.headers[i].required = false;
													config.headers[i].name = '';
													config.headers[i].description = '';
													config.headers[i].sensitive = false;
												}
												config.headers[i].value = '';

												if (option.id === 'options') {
													if (!config.headers[i].options) {
														config.headers[i].options = [{ name: '', value: '', description: '' }];
													}
												} else {
													config.headers[i].options = undefined;
												}
											}}
											id={`header-value-type-${i}`}
										/>
									{/if}
								</div>
								{#if config.headers[i].options}
									<CustomConfigurationOptions
										bind:data={config.headers[i]}
										id={`header-options-${i}`}
										{readonly}
										showRequired={showRequired?.headers}
										showInvalid={showInvalid?.headers}
									/>
								{/if}
								{#if config.headers[i].required}
									<div class="flex w-full flex-col gap-1">
										<label for={`header-name-${i}`} class="text-sm font-light"
											>{m.core_name()}</label
										>
										<input
											id={`header-name-${i}`}
											class="text-input-filled bg-base-100 w-full shadow-none"
											bind:value={config.headers[i].name}
											disabled={readonly}
										/>
									</div>
									<div class="flex w-full flex-col gap-1">
										<label for={`header-description-${i}`} class="text-sm font-light"
											>{m.core_description()}</label
										>
										<input
											id={`header-description-${i}`}
											class="text-input-filled bg-base-100 w-full shadow-none"
											bind:value={config.headers[i].description}
											disabled={readonly}
										/>
									</div>
									<div class="flex w-full flex-col gap-1">
										<label
											for={`header-prefix-${i}`}
											class="flex items-center gap-1 text-sm font-light"
										>
											{m.mcps_value_prefix()}
											<InfoTooltip
												text={m.mcps_catalog_remote_remote_value_prefix_tooltip()}
												popoverWidth="lg"
											/>
										</label>
										<input
											id={`header-prefix-${i}`}
											class="text-input-filled bg-base-100 w-full shadow-none"
											bind:value={config.headers[i].prefix}
											disabled={readonly}
										/>
									</div>
									<Toggle
										classes={{ label: 'text-sm text-inherit' }}
										disabled={readonly}
										label={m.mcps_field_sensitive()}
										labelInline
										checked={!!header.sensitive}
										onChange={(checked) => {
											if (config.headers?.[i]) {
												config.headers[i].sensitive = checked;
											}
										}}
									/>
								{:else}
									{#if secretBindingTargets && !version.current.hideK8sDetails}
										<SecretBindingPicker
											classes={{
												input: 'bg-base-100 dark:bg-base-200'
											}}
											bind:field={config.headers[i]}
											targets={secretBindingTargets}
											{readonly}
										/>
									{/if}
									{#if !usesSecretBindingSource(config.headers[i])}
										<div class="flex flex-col gap-2">
											{#if variant === 'server'}
												<label for={`header-description-${i}`} class="text-sm font-light"
													>{m.core_col_value()}</label
												>
											{/if}
											<input
												id={`header-description-${i}`}
												class="text-input-filled bg-base-100 w-full shadow-none"
												bind:value={config.headers[i].value}
												disabled={readonly}
											/>
										</div>
									{/if}
								{/if}
							</div>

							{#if !readonly}
								<IconButton
									variant="danger2"
									onclick={() => {
										config.headers?.splice(i, 1);
									}}
									tooltip={{ text: m.mcps_catalog_remote_remote_delete_header() }}
								>
									<Trash2 class="size-4" />
								</IconButton>
							{/if}
						</div>
					{/if}
				{/each}
			{/if}
			{#if !readonly}
				<div class="flex justify-end">
					<button
						type="button"
						class="btn btn-secondary btn-sm flex items-center gap-1"
						onclick={() => {
							if (!config.headers) {
								config.headers = [];
							}
							config.headers?.push({
								key: '',
								description: '',
								name: '',
								value: '',
								required: false,
								sensitive: false,
								file: false
							});
						}}
					>
						<Plus class="size-4" />
						{m.mcps_config_usage_header()}
					</button>
				</div>
			{/if}
		</div>
	</div>
{/snippet}

{#if variant === 'server'}
	{@const serverConfig = config as RemoteRuntimeConfigAdmin}
	<div
		id={CATALOG_SERVER_FIELD_IDS.remoteURL}
		class="dark:bg-base-200 dark:border-base-400 bg-base-100 flex flex-col gap-6 rounded-lg border border-transparent p-4 shadow-sm"
		in:fade={{ duration: 200 }}
	>
		<h4 class="text-sm font-semibold">{m.mcps_catalog_remote_remote_runtime_title()}</h4>
		<div class="flex flex-col gap-2">
			<label
				for="multi-user-remote-url"
				class={twMerge('w-24 text-sm font-light', showRequired?.url && 'error')}>URL</label
			>
			<input
				id="multi-user-remote-url"
				class={twMerge(
					'text-input-filled dark:bg-base-100 flex grow',
					showRequired?.url && 'error'
				)}
				bind:value={serverConfig.url}
				disabled={readonly}
				placeholder={m.mcps_example({ example: 'https://api.example.com/mcp' })}
				oninput={() => {
					onFieldChange?.('url');
				}}
			/>
		</div>

		{@render children?.()}
	</div>
	{#if !hideHeaders}
		{@render remoteHeaders(false)}
	{/if}
	{@render afterHeaders?.()}
{:else if !showAdvanced}
	{@const remoteConfig = config as RemoteCatalogConfigAdmin}
	<!-- For catalog entries, show simple fixed URL when not in advanced mode -->
	<div
		id={CATALOG_SERVER_FIELD_IDS.remoteURL}
		class="dark:bg-base-200 dark:border-base-400 bg-base-100 flex flex-col gap-6 rounded-lg border border-transparent p-4 shadow-sm"
		in:fade={{ duration: 200 }}
	>
		<div class="flex flex-col gap-2">
			<label
				for="basic-url"
				class={twMerge('w-24 text-sm font-light', showRequired?.fixedURL && 'error')}>URL</label
			>
			<input
				id="basic-url"
				class={twMerge(
					'text-input-filled dark:bg-base-100 flex grow',
					showRequired?.fixedURL && 'error'
				)}
				aria-required="true"
				bind:value={remoteConfig.fixedURL}
				disabled={readonly || showAdvanced}
			/>
		</div>

		{@render children?.()}
	</div>
{:else if showAdvanced}
	<div class="flex w-full flex-col gap-8" in:slide>
		<div
			id={CATALOG_SERVER_FIELD_IDS.remoteConnection}
			class="dark:bg-base-200 dark:border-base-400 bg-base-100 flex flex-col gap-4 rounded-lg border border-transparent p-4 shadow-sm"
		>
			<div class="flex items-center gap-4 {readonly ? 'hidden' : ''}">
				<label for="remote-type" class="shrink-0 text-sm font-light"
					>{m.mcps_catalog_remote_remote_restrict_connections()}</label
				>
				<Select
					classes={{
						root: 'flex grow'
					}}
					options={[
						{ label: m.mcps_catalog_remote_remote_exact_url(), id: 'fixedURL' },
						...(!disableHostnameOption ? [{ label: m.core_col_hostname(), id: 'hostname' }] : []),
						{ label: m.mcps_catalog_remote_remote_url_template(), id: 'urlTemplate' }
					]}
					selected={selectedType}
					onSelect={(option) => {
						const catalogConfig = config as RemoteCatalogConfigAdmin;
						if (option.id === 'fixedURL') {
							catalogConfig.hostname = undefined;
							catalogConfig.urlTemplate = undefined;
							selectedType = 'fixedURL';
							catalogConfig.fixedURL = '';
						} else if (option.id === 'hostname') {
							catalogConfig.fixedURL = undefined;
							catalogConfig.urlTemplate = undefined;
							catalogConfig.hostname = '';
							selectedType = 'hostname';
						} else if (option.id === 'urlTemplate') {
							catalogConfig.fixedURL = undefined;
							catalogConfig.hostname = undefined;
							catalogConfig.tunnelName = undefined;
							catalogConfig.urlTemplate = '';
							selectedType = 'urlTemplate';
						}
					}}
				/>
			</div>
			{#if selectedType === 'fixedURL' && typeof (config as RemoteCatalogConfigAdmin).fixedURL !== 'undefined'}
				{@const remoteConfig = config as RemoteCatalogConfigAdmin}
				<div class="flex flex-col gap-2">
					<label
						for="remote-url"
						class={twMerge('min-w-18 text-sm font-light', showRequired?.fixedURL && 'error')}
						>{m.mcps_catalog_remote_remote_exact_url()}</label
					>
					<input
						class={twMerge(
							'text-input-filled dark:bg-base-100 flex grow',
							showRequired?.fixedURL && 'error'
						)}
						bind:value={remoteConfig.fixedURL}
						disabled={readonly}
						placeholder={m.mcps_example({ example: 'https://custom.mcpserver.example.com/go/to' })}
						oninput={() => {
							onFieldChange?.('fixedURL');
						}}
						aria-required="true"
					/>
				</div>
			{:else if selectedType === 'hostname' && typeof (config as RemoteCatalogConfigAdmin).hostname !== 'undefined'}
				{@const remoteConfig = config as RemoteCatalogConfigAdmin}
				<div class="flex items-center gap-2">
					<label
						for="remote-url"
						class={twMerge('min-w-18 text-sm font-light', showRequired?.hostname && 'error')}
						>{m.core_col_hostname()}</label
					>
					<input
						class={twMerge(
							'text-input-filled dark:bg-base-100 flex grow',
							showRequired?.hostname && 'error'
						)}
						bind:value={remoteConfig.hostname}
						disabled={readonly}
						placeholder={m.mcps_example({ example: 'mycustomdomain' })}
						oninput={() => {
							onFieldChange?.('hostname');
						}}
						aria-required="true"
					/>
				</div>
			{:else if selectedType === 'urlTemplate' && typeof (config as RemoteCatalogConfigAdmin).urlTemplate !== 'undefined'}
				{@const remoteConfig = config as RemoteCatalogConfigAdmin}
				<div class="flex flex-col gap-4">
					<div class="flex flex-col gap-2">
						<label
							for="remote-url-template"
							class={twMerge(
								'shrink-0 min-w-18 text-sm font-light',
								showRequired?.urlTemplate && 'error'
							)}>{m.mcps_catalog_remote_remote_url_template()}</label
						>
						<input
							class={twMerge(
								'text-input-filled dark:bg-base-100 flex grow',
								showRequired?.urlTemplate && 'error'
							)}
							bind:value={remoteConfig.urlTemplate}
							disabled={readonly}
							placeholder={m.mcps_example({
								example: 'https://' + '$' + '{API_HOST}/api/' + '$' + '{VERSION}/endpoint'
							})}
							oninput={() => {
								onFieldChange?.('urlTemplate');
							}}
							aria-required="true"
						/>
					</div>

					<!-- Info message about header interpolation -->
					<div class="notification-info p-3 text-sm font-light">
						<div class="flex items-start gap-3">
							<Info class="mt-0.5 size-5 shrink-0" />
							<div class="flex flex-col gap-1">
								<p class="font-semibold">{m.mcps_catalog_remote_remote_variable_interpolation()}</p>
								<p>
									{m.mcps_catalog_remote_remote_interpolation_prefix()}<code
										class="rounded bg-base-300 px-1 py-0.5">${'{VARIABLE_NAME}'}</code
									>{m.mcps_catalog_remote_remote_interpolation_suffix()}
								</p>
								<p class="text-xs">
									{m.mcps_catalog_remote_remote_example_label()}
									<code class="rounded bg-base-300 px-1 py-0.5 text-xs"
										>https://${'{WORKSPACE_URL}'}/api/2.0/mcp/genie/${'{SPACE_ID}'}</code
									>
								</p>
							</div>
						</div>
					</div>

					<div class="notification-alert p-3 text-sm font-light">
						<div class="flex items-start gap-3">
							<TriangleAlert class="mt-0.5 size-5 shrink-0" />
							<div class="flex flex-col gap-1">
								<p class="font-semibold">{m.mcps_catalog_remote_remote_urls_not_secret()}</p>
								<p>
									{m.mcps_catalog_remote_remote_sensitive_warning_prefix()}<code
										>Authorization: Bearer &lt;token&gt;</code
									>{m.mcps_catalog_remote_remote_sensitive_warning_suffix()}
								</p>
							</div>
						</div>
					</div>
				</div>
			{/if}

			{#if tunnels !== undefined || tunnelsLoading}
				{@const remoteConfig = config as RemoteCatalogConfigAdmin}
				<div class="flex flex-col gap-2" aria-busy={tunnelsLoading}>
					<label for="remote-tunnel" class="text-sm font-light"
						>{m.mcps_catalog_remote_remote_tunnel()}</label
					>
					<Select
						id="remote-tunnel"
						options={tunnelOptions}
						selected={remoteConfig.tunnelName}
						placeholder={tunnelsLoading
							? m.mcps_catalog_remote_remote_loading_tunnels()
							: m.mcps_catalog_remote_remote_no_tunnel()}
						disabled={readonly || tunnelsLoading || selectedType === 'urlTemplate'}
						searchInDropdown={tunnelOptions.length > 8}
						onSelect={(option) => {
							remoteConfig.tunnelName = String(option.id);
						}}
						onClear={!readonly && !tunnelsLoading && selectedType !== 'urlTemplate'
							? () => {
									remoteConfig.tunnelName = undefined;
								}
							: undefined}
					/>
					<p class="text-muted-content text-xs font-light">
						{#if tunnelsLoading}
							<span class="flex items-center gap-1.5" role="status">
								<Loading class="size-3.5" />
								{m.mcps_catalog_remote_remote_loading_mcp_tunnels()}
							</span>
						{:else if selectedType === 'urlTemplate'}
							{m.mcps_catalog_remote_remote_tunnels_unsupported()}
						{:else if tunnelOptions.length === 0}
							{m.mcps_catalog_remote_remote_no_tunnels()}
						{:else}
							{m.mcps_catalog_remote_remote_tunnel_hint()}
						{/if}
					</p>
				</div>
			{/if}

			{@render children?.()}
		</div>
	</div>
	{#if !hideHeaders}
		{@render remoteHeaders(selectedType === 'urlTemplate')}
	{/if}
	{@render afterHeaders?.()}
	<!-- Static OAuth Configuration -->
	{#if config && !disableStaticOAuth}
		{@const remoteConfig = config as RemoteCatalogConfigAdmin}
		<div
			id={CATALOG_SERVER_FIELD_IDS.remoteStaticOAuth}
			class="dark:bg-base-200 dark:border-base-400 bg-base-100 flex flex-col gap-4 rounded-lg border border-transparent p-4 shadow-sm"
		>
			<div class="flex justify-between">
				<button
					type="button"
					class="flex grow cursor-pointer flex-col gap-1 text-left"
					disabled={readonly}
					onclick={() => {
						if (readonly) return;
						remoteConfig.staticOAuthRequired = !remoteConfig.staticOAuthRequired;
					}}
				>
					<div class="flex items-center gap-1">
						<h4
							class={twMerge(
								'text-sm font-semibold',
								!remoteConfig.staticOAuthRequired && 'opacity-50'
							)}
						>
							{m.mcps_catalog_remote_remote_static_oauth()}
						</h4>
					</div>
					<p class="text-muted-content text-xs font-light">
						{m.mcps_catalog_remote_remote_static_oauth_description()}
					</p>
				</button>
				<div class="flex self-start">
					<Toggle
						classes={{ label: 'text-sm text-inherit' }}
						disabled={readonly}
						label={remoteConfig.staticOAuthRequired
							? m.mcps_catalog_remote_remote_disable_static_oauth()
							: m.mcps_catalog_remote_remote_enable_static_oauth()}
						checked={!!remoteConfig.staticOAuthRequired}
						onChange={(checked) => {
							remoteConfig.staticOAuthRequired = checked;
						}}
					/>
				</div>
			</div>

			{#if remoteConfig.staticOAuthRequired}
				<div in:slide={{ axis: 'y' }} class="flex flex-col gap-4">
					{#if isNewEntry}
						<div class="notification-info p-3 text-sm font-light">
							<div class="flex items-start gap-3">
								<Info class="mt-0.5 size-5 shrink-0" />
								<p>{m.mcps_catalog_remote_remote_oauth_after_saving()}</p>
							</div>
						</div>
					{:else if onConfigureOAuth}
						<button
							class="btn btn-secondary flex w-fit items-center gap-2 text-sm"
							onclick={onConfigureOAuth}
							disabled={!canConfigureOAuthCredentials}
							type="button"
						>
							<Settings class="size-4" />
							{m.mcps_catalog_configure_oauth_credentials()}
						</button>
					{/if}
				</div>
			{/if}
		</div>
	{/if}
{/if}

{#if showAdvanced}
	{#if !disableStaticOAuth}
		<fieldset
			class="min-w-0"
			aria-labelledby={scopeFieldId}
			aria-describedby={scopeFieldId + '-hint'}
			disabled={readonly}
		>
			<div class="flex items-center justify-between gap-2">
				<h4 id={scopeFieldId} class="text-sm font-medium">{m.mcps_oauth_requested_scopes()}</h4>
				{#if canQueryScopes && !readonly}
					<button
						type="button"
						class="btn btn-secondary shrink-0"
						disabled={!queryURL || loadingScopes}
						onclick={queryScopes}
					>
						{#if loadingScopes}<Loading class="size-4" />{/if}
						{m.mcps_oauth_query_scopes()}
					</button>
				{/if}
			</div>
			<p id={scopeFieldId + '-hint'} class="text-muted-content text-xs">
				{m.mcps_oauth_requested_scopes_hint()}
			</p>
			{#if scopeError}<p role="alert">{scopeError}</p>
			{:else if fetchedScopes?.length === 0}<p role="status">{m.mcps_oauth_query_empty()}</p>{/if}
			<ul class="mt-2 flex list-none flex-col gap-1 p-0">
				{#each visibleScopes as scope (scope)}
					<li>
						<label class="flex w-fit max-w-full items-start gap-2 py-1 text-sm">
							<input
								type="checkbox"
								class="mt-0.5 shrink-0"
								checked={config.scopes?.includes(scope) ?? false}
								onchange={(event) => toggleScope(scope, event.currentTarget.checked)}
							/>
							<span class="min-w-0 [overflow-wrap:anywhere]">{scope}</span>
						</label>
					</li>
				{/each}
				{#if !readonly}
					{#each customRows as row (row)}
						<li>
							<input
								class="input w-full"
								aria-label={m.mcps_oauth_custom_scope()}
								placeholder={m.mcps_oauth_custom_scope()}
								value={row.value}
								oninput={(event) => editCustomScope(row, event.currentTarget.value)}
								onblur={() => {
									if (!row.value.trim() && row !== customRows.at(-1)) {
										customRows = customRows.filter((item) => item !== row);
									}
								}}
							/>
						</li>
					{/each}
				{/if}
			</ul>
		</fieldset>
	{/if}
	<LocalhostCallbackForm bind:config {readonly} />
	{#if injectObotHeaders !== undefined}
		<InjectObotHeaders bind:selected={injectObotHeaders} {readonly} />
	{/if}
{/if}

<button
	id={CATALOG_SERVER_FIELD_IDS.remoteAdvancedBtn}
	type="button"
	class="btn btn-text pl-0"
	onclick={() => {
		showAdvanced = !showAdvanced;

		if (!showAdvanced && variant === 'catalog') {
			if (!readonly && injectObotHeaders !== undefined) {
				injectObotHeaders = [];
			}
			const catalogConfig = config as RemoteCatalogConfigAdmin;
			catalogConfig.scopes = undefined;
			savedOptions = [];
			checkedScopes = [];
			customRows = [{ value: '' }];
			catalogConfig.hostname = undefined;
			catalogConfig.tunnelName = undefined;
			catalogConfig.urlTemplate = undefined;
			catalogConfig.localhostCallbackEnabled = undefined;
			catalogConfig.localhostCallbackPath = undefined;
			catalogConfig.fixedURL = catalogConfig.fixedURL ?? '';
		}
	}}
>
	{showAdvanced
		? variant === 'catalog'
			? m.mcps_catalog_remote_remote_reset_default()
			: m.mcps_catalog_remote_hide_advanced()
		: m.mcps_catalog_remote_remote_advanced()}
</button>
