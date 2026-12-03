import { reactive } from '../../../tests/helpers/reactive.svelte';
import { worker } from '../../../tests/mocks/worker';
import RemoteRuntimeForm from './RemoteRuntimeForm.svelte';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

it('queries the entered URL and lets the admin select discovered scopes', async () => {
	const config = reactive({ fixedURL: 'https://gmail.example/mcp', scopes: ['read'] });
	const received = vi.fn();
	worker.use(
		http.post('/api/remote-oauth-scopes', async ({ request }) => {
			received(await request.json());
			return HttpResponse.json({ scopes: ['read', 'send'] });
		})
	);
	await render(RemoteRuntimeForm, { config, canQueryScopes: true });
	await page.getByRole('button', { name: 'Query scopes' }).click();
	await expect.element(page.getByRole('checkbox', { name: 'read', exact: true })).toBeChecked();
	const send = page.getByRole('checkbox', { name: 'send', exact: true });
	await expect.element(send).not.toBeChecked();
	expect(received).toHaveBeenCalledWith({ url: 'https://gmail.example/mcp' });
	await send.click();
	await vi.waitFor(() => expect(config.scopes).toEqual(['read', 'send']));
});

it('preserves the selection when the server advertises no scopes', async () => {
	const config = reactive({ url: 'https://gmail.example/mcp', scopes: ['custom'] });
	worker.use(http.post('/api/remote-oauth-scopes', () => HttpResponse.json({ scopes: [] })));
	await render(RemoteRuntimeForm, { config, variant: 'server', canQueryScopes: true });
	await page.getByRole('button', { name: 'Query scopes' }).click();
	await expect
		.element(page.getByText('The server did not advertise any OAuth scopes.'))
		.toBeVisible();
	await expect.element(page.getByRole('checkbox', { name: 'custom', exact: true })).toBeChecked();
	await page.getByRole('checkbox', { name: 'Other', exact: true }).click();
	await page.getByRole('textbox', { name: 'Custom scope' }).fill('custom new-scope');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect.element(page.getByRole('checkbox', { name: 'new-scope' })).toBeChecked();
	expect(config.scopes).toEqual(['custom', 'new-scope']);
});
