import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';

export async function fixtureVerificationLink(
	client: APIRequestContext,
	email: string
): Promise<URL> {
	const mailbox = await client.get('http://localhost:8082/_fixture/state', {
		params: { recipient: email }
	});
	expect(mailbox.ok()).toBe(true);
	const captured: { mail: { text: string }[] } = await mailbox.json();
	const verification = captured.mail
		.flatMap((mail) => mail.text.match(/https?:\/\/[^\s<>]+/g) || [])
		.find((url) => url.includes('/verify-email'));
	expect(verification).toBeTruthy();
	return new URL(verification!);
}

export async function verifyFixtureEmail(
	client: APIRequestContext,
	email: string
): Promise<APIResponse> {
	const url = await fixtureVerificationLink(client, email);
	const token =
		new URLSearchParams(url.hash.slice(1)).get('token') ?? url.searchParams.get('token');
	const verified = await client.post('/api/v1/auths/verify-email', { data: { token } });
	expect(verified.ok()).toBe(true);
	return verified;
}
