import { requestJSON } from '$lib/utils/airis/request_json';
import { IMAGES_API_BASE_URL } from '$lib/constants';

export type ImageWorkflowNode = { type: string; key: string; node_ids: string[] };
export type ImageModel = { id: string; name: string };
export type ImageConfig = {
	ENABLE_IMAGE_GENERATION: boolean;
	ENABLE_IMAGE_PROMPT_GENERATION: boolean;
	ENABLE_IMAGE_EDIT: boolean;
	IMAGE_GENERATION_DEFAULT_MODEL: string;
	IMAGE_EDIT_DEFAULT_MODEL: string;
	IMAGE_CONNECTIONS: Record<string, unknown>[];
};

export const getConfig = (token = '', signal?: AbortSignal): Promise<ImageConfig> =>
	requestJSON(`${IMAGES_API_BASE_URL}/config`, token, undefined, signal, 'Image request');

export const updateConfig = (
	token: string,
	config: ImageConfig,
	signal?: AbortSignal
): Promise<ImageConfig> =>
	requestJSON(`${IMAGES_API_BASE_URL}/config/update`, token, config, signal, 'Image request');

export const verifyImageConnection = (
	token = '',
	connection: object,
	signal?: AbortSignal
): Promise<{ id: string; name?: string; image?: boolean }[]> =>
	requestJSON(`${IMAGES_API_BASE_URL}/connections/verify`, token, connection, signal, 'Image request');

export const getImageConnectionModels = async (token: string = '') => {
	let error = null;

	const res = await fetch(`${IMAGES_API_BASE_URL}/connections/models`, {
		method: 'GET',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			...(token && { authorization: `Bearer ${token}` })
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			if ('detail' in err) {
				error = err.detail;
			} else {
				error = 'Server connection failed';
			}
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getImageModels = (
	token = '',
	signal?: AbortSignal
): Promise<import('$lib/stores').ImageModel[]> =>
	requestJSON(`${IMAGES_API_BASE_URL}/models`, token, undefined, signal, 'Image request');

export const imageGenerations = async (token: string = '', prompt: string) => {
	let error = null;

	const res = await fetch(`${IMAGES_API_BASE_URL}/generations`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			...(token && { authorization: `Bearer ${token}` })
		},
		body: JSON.stringify({
			prompt: prompt
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			if ('detail' in err) {
				if (Array.isArray(err.detail)) {
					error = err.detail.map((e: { msg?: string }) => e.msg || JSON.stringify(e)).join(', ');
				} else {
					error = err.detail;
				}
			} else {
				error = 'Server connection failed';
			}
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const imageEdits = async (
	token: string = '',
	images: string | string[],
	prompt: string,
	model?: string,
	size?: string,
	n?: number,
	background?: string
) => {
	let error = null;

	const res = await fetch(`${IMAGES_API_BASE_URL}/edit`, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/json',
			...(token && { authorization: `Bearer ${token}` })
		},
		body: JSON.stringify({
			image: images,
			prompt,
			...(model && { model }),
			...(size && { size }),
			...(n && { n }),
			...(background && { background })
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			if ('detail' in err) {
				if (Array.isArray(err.detail)) {
					error = err.detail.map((e: { msg?: string }) => e.msg || JSON.stringify(e)).join(', ');
				} else {
					error = err.detail;
				}
			} else {
				error = 'Server connection failed';
			}
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const verifyConnection = async (
	token: string,
	connection: { engine: string; url: string; key?: string | null },
	signal?: AbortSignal
): Promise<boolean> => {
	await verifyImageConnection(token, { ...connection, type: connection.engine }, signal);
	return true;
};
export const getImageGenerationModels = getImageModels;
