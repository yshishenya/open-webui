import { requestJSON } from '$lib/utils/airis/request_json';
import type { SuggestionPrompt } from '$lib/utils/airis/model-types';
import { WEBUI_API_BASE_URL, WEBUI_BASE_URL } from '$lib/constants';
import type { Banner } from '$lib/types';
import type { TerminalServerConnection, ToolServerConnection } from '$lib/utils/airis/frontend-contracts';
import { requestModelConnection } from '$lib/utils/airis/model_connection_request';
import type { Visibility } from '$lib/utils/ui-visibility';

export const setInterfaceVisibility = async (
	token: string,
	visibility: Visibility
): Promise<Visibility> => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/interface/visibility`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		},
		body: JSON.stringify({ visibility })
	});
	if (!res.ok) throw (await res.json()).detail;
	return (await res.json()).visibility;
};

export const importConfig = async (
	token: string,
	config: object
): Promise<Record<string, unknown>> => {
	const res = await requestJSON<unknown>(
		`${WEBUI_API_BASE_URL}/configs/import`,
		token,
		{ config },
		undefined,
		'Config import'
	);
	if (!res || typeof res !== 'object' || Array.isArray(res)) {
		throw new Error('Invalid configuration response');
	}
	return res as Record<string, unknown>;
};

export const exportConfig = async (token: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/export`, {
		method: 'GET',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getConnectionsConfig = async (token: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/connections`, {
		method: 'GET',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const setConnectionsConfig = async (token: string, config: object) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/connections`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			...config
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

type ToolServersConfig = { TOOL_SERVER_CONNECTIONS: ToolServerConnection[] };
const readToolServersConfig = async (response: Response): Promise<ToolServersConfig> => {
	const data: unknown = await response.json();
	if (
		!data ||
		typeof data !== 'object' ||
		!('TOOL_SERVER_CONNECTIONS' in data) ||
		!Array.isArray(data.TOOL_SERVER_CONNECTIONS)
	)
		throw new Error('Invalid tool server configuration');
	return data as ToolServersConfig;
};

export const getToolServerConnections = async (
	token: string,
	signal?: AbortSignal
): Promise<ToolServersConfig> =>
	requestModelConnection(
		`${WEBUI_API_BASE_URL}/configs/connectors`,
		{
			method: 'GET',
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
		},
		signal,
		readToolServersConfig
	);

export const setToolServerConnections = async (
	token: string,
	connections: ToolServersConfig,
	signal?: AbortSignal
): Promise<ToolServersConfig> =>
	requestModelConnection(
		`${WEBUI_API_BASE_URL}/configs/connectors`,
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
			body: JSON.stringify(connections)
		},
		signal,
		readToolServersConfig
	);

export {
	putOrchestratorPolicy,
	getOrchestratorPolicy,
	putOrchestratorLifecycle,
	getOrchestratorLifecycle,
	refreshOrchestratorTerminals
} from '$lib/utils/airis/terminal_connection_request';

/**
 * Detect whether a terminal server URL points to an Orchestrator or a direct
 * Open Terminal instance.
 *
 * - GET {url}/api/v1/policies → 200 → "orchestrator"
 * - GET {url}/api/config      → 200 → "terminal"
 * - Neither                         → null
 */
export const detectTerminalServerType = async (
	url: string,
	key: string
): Promise<'orchestrator' | 'terminal' | null> => {
	const baseUrl = url.replace(/\/$/, '');
	const headers: Record<string, string> = {};
	if (key) {
		headers['Authorization'] = `Bearer ${key}`;
	}

	// Orchestrators expose a policies API; plain terminals don't.
	try {
		const res = await fetch(`${baseUrl}/api/v1/policies`, { headers });
		if (res.ok) return 'orchestrator';
	} catch {
		// ignore
	}

	// Fall back to open-terminal config endpoint.
	try {
		const res = await fetch(`${baseUrl}/api/config`, { headers });
		if (res.ok) return 'terminal';
	} catch {
		// ignore
	}

	return null;
};

export const verifyToolServerConnection = async (
	token: string,
	connection: ToolServerConnection,
	signal?: AbortSignal
): Promise<Record<string, unknown>> =>
	requestModelConnection(
		`${WEBUI_API_BASE_URL}/configs/connectors/verify`,
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
			body: JSON.stringify(connection)
		},
		signal
	);

type RegisterOAuthClientForm = {
	auth_type?: string;
	url: string;
	client_id: string;
	client_name?: string;
	client_secret?: string;
	oauth_server_url?: string;
	oauth_scope?: string;
};

export const registerOAuthClient = async (
	token: string,
	formData: RegisterOAuthClientForm,
	type: null | string = null,
	signal?: AbortSignal
): Promise<{ status: boolean; oauth_client_info: string }> => {
	const searchParams = type ? `?type=${encodeURIComponent(type)}` : '';
	return requestModelConnection(
		`${WEBUI_API_BASE_URL}/configs/oauth/clients/register${searchParams}`,
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
			body: JSON.stringify(formData)
		},
		signal
	);
};

export const getOAuthClientAuthorizationUrl = (clientId: string, type: null | string = null) => {
	const oauthClientId = type ? `${type}:${clientId}` : clientId;
	return `${WEBUI_BASE_URL}/oauth/clients/${oauthClientId}/authorize`;
};

export const initiateOAuthRedirect = (tool: {
	id: string;
	serverId: string;
	authType?: string | null;
}) => {
	sessionStorage.setItem('pendingOAuthToolId', tool.id);
	sessionStorage.setItem('oauthRedirectInProgressToolId', tool.id);
	const authUrl = getOAuthClientAuthorizationUrl(tool.serverId, tool.authType ?? 'mcp');
	window.open(authUrl, '_self', 'noopener');
};

export type CodeExecutionConfig = {
	ENABLE_CODE_EXECUTION: boolean;
	CODE_EXECUTION_ENGINE: string;
	CODE_EXECUTION_JUPYTER_URL: string | null;
	CODE_EXECUTION_JUPYTER_AUTH: string | null;
	CODE_EXECUTION_JUPYTER_AUTH_TOKEN: string | null;
	CODE_EXECUTION_JUPYTER_AUTH_PASSWORD: string | null;
	CODE_EXECUTION_JUPYTER_TIMEOUT: number | null;
	ENABLE_CODE_INTERPRETER: boolean;
	CODE_INTERPRETER_ENGINE: string;
	CODE_INTERPRETER_PROMPT_TEMPLATE: string | null;
	CODE_INTERPRETER_JUPYTER_URL: string | null;
	CODE_INTERPRETER_JUPYTER_AUTH: string | null;
	CODE_INTERPRETER_JUPYTER_AUTH_TOKEN: string | null;
	CODE_INTERPRETER_JUPYTER_AUTH_PASSWORD: string | null;
	CODE_INTERPRETER_JUPYTER_TIMEOUT: number | null;
};

export const getCodeExecutionConfig = async (
	token: string
): Promise<CodeExecutionConfig | null> => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/code_execution`, {
		method: 'GET',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const setCodeExecutionConfig = async (
	token: string,
	config: CodeExecutionConfig | null
): Promise<CodeExecutionConfig | null> => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/code_execution`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			...config
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getModelsDefaults = async (token: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/models/defaults`, {
		method: 'GET',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export type ModelsConfig = {
	DEFAULT_MODELS: string | null;
	DEFAULT_PINNED_MODELS: string | null;
	MODEL_ORDER_LIST: (string | null)[];
	DEFAULT_MODEL_METADATA: Record<string, unknown> | null;
	DEFAULT_MODEL_PARAMS: Record<string, unknown> | null;
};

export const getModelsConfig = async (token: string): Promise<ModelsConfig | null> => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/models`, {
		method: 'GET',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const setModelsConfig = async (
	token: string,
	config: object
): Promise<ModelsConfig | null> => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/models`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			...config
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getSubagentsConfig = async (token: string) => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/subagents`, {
		method: 'GET',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		}
	});
	if (!res.ok) throw await res.json();
	return res.json();
};

export const setSubagentsConfig = async (token: string, config: object) => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/subagents`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		},
		body: JSON.stringify(config)
	});
	if (!res.ok) throw await res.json();
	return res.json();
};

export const setDefaultPromptSuggestions = async (
	token: string,
	promptSuggestions: SuggestionPrompt[] | null,
	promptSuggestionsI18n: Record<string, unknown> = {}
): Promise<{ suggestions: SuggestionPrompt[] | null; i18n: Record<string, unknown> }> => {
	const result = await requestJSON<{ suggestions: SuggestionPrompt[] | null; i18n: Record<string, unknown> }>(
		`${WEBUI_API_BASE_URL}/configs/suggestions`,
		token,
		{ suggestions: promptSuggestions, i18n: promptSuggestionsI18n },
		undefined,
		'Prompt suggestions'
	);
	if (!result || !(result.suggestions === null || (Array.isArray(result.suggestions) && result.suggestions.every(
		(row) => row && typeof row.content === 'string' && Array.isArray(row.title) && row.title.every((part: unknown) => typeof part === 'string')
	)))) throw new Error('Invalid prompt suggestions response');
	return result;
};

export const getBanners = async (token: string): Promise<Banner[]> => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/banners`, {
		method: 'GET',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const setBanners = async (token: string, banners: Banner[]) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/banners`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		},
		body: JSON.stringify({
			banners: banners
		})
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getConnectionsCatalog = async (token: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/connections/catalog`, {
		method: 'GET',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getConnectorsCatalog = async (token: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/connectors/catalog`, {
		method: 'GET',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		}
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

export const getConnectorAuth = async (token: string, url: string) => {
	let error = null;

	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/connectors/auth`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		},
		body: JSON.stringify({ url })
	})
		.then(async (res) => {
			if (!res.ok) throw await res.json();
			return res.json();
		})
		.catch((err) => {
			console.error(err);
			error = err.detail;
			return null;
		});

	if (error) {
		throw error;
	}

	return res;
};

type MachineConnections = { MACHINE_CONNECTIONS: TerminalServerConnection[] };
type TerminalConnections = { TERMINAL_SERVER_CONNECTIONS: TerminalServerConnection[] };

const requestMachineConnections = async (
	token: string,
	body?: object,
	signal?: AbortSignal
): Promise<MachineConnections> => {
	const result = await requestJSON<MachineConnections>(
		`${WEBUI_API_BASE_URL}/configs/machines`, token, body, signal, 'Machine connections'
	);
	if (!Array.isArray(result?.MACHINE_CONNECTIONS) ||
		!result.MACHINE_CONNECTIONS.every((machine) => typeof machine?.url === 'string')) {
		throw new Error('Invalid machine connections response');
	}
	return result;
};

export const getMachineConnections = (token: string, signal?: AbortSignal) =>
	requestMachineConnections(token, undefined, signal);

export const setMachineConnections = (token: string, connections: object, signal?: AbortSignal) =>
	requestMachineConnections(token, connections, signal);

export const getTerminalServerConnections = async (
	token: string, signal?: AbortSignal
): Promise<TerminalConnections> => ({
	TERMINAL_SERVER_CONNECTIONS: (await getMachineConnections(token, signal)).MACHINE_CONNECTIONS
});

export const setTerminalServerConnections = async (
	token: string, connections: TerminalConnections, signal?: AbortSignal
): Promise<TerminalConnections> => {
	const result = await setMachineConnections(
		token, { MACHINE_CONNECTIONS: connections.TERMINAL_SERVER_CONNECTIONS }, signal
	);
	return { TERMINAL_SERVER_CONNECTIONS: result.MACHINE_CONNECTIONS };
};

export const verifyMachineConnection = (token: string, connection: object, signal?: AbortSignal) =>
	requestJSON<{ status: boolean; type?: 'orchestrator' | 'terminal' }>(
		`${WEBUI_API_BASE_URL}/configs/machines/verify`, token, connection, signal, 'Verify machine connection'
	);

export const verifyTerminalServerConnection = verifyMachineConnection;

export const getRouterModelsConfig = async (token: string) => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/router_models`, {
		method: 'GET',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		}
	});
	if (!res.ok) throw await res.json();
	return res.json();
};

export const setRouterModelsConfig = async (token: string, config: object) => {
	const res = await fetch(`${WEBUI_API_BASE_URL}/configs/router_models`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${token}`
		},
		body: JSON.stringify(config)
	});
	if (!res.ok) throw await res.json();
	return res.json();
};
