import OAuthMetadataDebug from './OAuthMetadataDebug.svelte';
import { expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

it('distinguishes advertised scopes from the scope requested for registration', async () => {
	await render(OAuthMetadataDebug, {
		metadata: {
			protectedResourceMetadata: { scopes_supported: ['read', 'write'] },
			clientRegistration: { scope: 'read' }
		}
	});
	await expect.element(page.getByText('Advertised OAuth scopes', { exact: true })).toBeVisible();
	await expect.element(page.getByText('read write', { exact: true })).toBeVisible();
	await expect.element(page.getByText('Requested OAuth scopes', { exact: true })).toBeVisible();
	await expect.element(page.getByText('read', { exact: true })).toBeVisible();
});
