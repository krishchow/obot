import RemoteRuntimeForm from './RemoteRuntimeForm.svelte';
import { expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

it.each([360, 1280])('lays out the scope controls at %i px', async (width) => {
	await page.viewport(width, 720);
	try {
		const scopes = [
			'https://www.googleapis.com/auth/gmail.settings.filters.readonly',
			'https://www.googleapis.com/auth/gmail.send'
		];
		await render(RemoteRuntimeForm, {
			config: { fixedURL: 'https://example.com/mcp', scopes },
			advertisedScopes: scopes,
			canQueryScopes: true
		});
		const input = page.getByRole('textbox', { name: 'Requested OAuth scopes' });
		const button = page.getByRole('button', { name: 'Query scopes' });
		await expect.element(input).toBeVisible();
		const field = input.element().getBoundingClientRect();
		const action = button.element().getBoundingClientRect();
		expect(action.left).toBeGreaterThanOrEqual(field.right);
		expect(action.top).toBeLessThan(field.bottom);
		expect(action.right).toBeLessThanOrEqual(width);
		const rows = page
			.getByRole('group', { name: 'Advertised OAuth scopes' })
			.getByRole('list')
			.getByRole('listitem');
		const first = rows.nth(0).element();
		expect(rows.nth(1).element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
			first.getBoundingClientRect().bottom
		);
		expect(first.scrollWidth).toBeLessThanOrEqual(first.clientWidth);
	} finally {
		await page.viewport(1280, 720);
	}
});
