// Only the methods used below; runtime SDKs remain loaded from Google's existing URLs.
interface GoogleDocsView {
	setMode(mode: string): GoogleDocsView;
	setIncludeFolders(include: boolean): GoogleDocsView;
	setSelectFolderEnabled(enabled: boolean): GoogleDocsView;
	setMimeTypes(types: string): GoogleDocsView;
}
interface GooglePickerBuilder {
	setMaxItems(count: number): GooglePickerBuilder;
	setAppId(appId: string): GooglePickerBuilder;
	enableFeature(feature: string): GooglePickerBuilder;
	addView(view: GoogleDocsView): GooglePickerBuilder;
	setOAuthToken(token: string): GooglePickerBuilder;
	setDeveloperKey(key: string): GooglePickerBuilder;
	setCallback(callback: (data: Record<string, unknown>) => void): GooglePickerBuilder;
	build(): { setVisible(visible: boolean): void };
}
export type GoogleDriveLoader = { load(name: string, ready: () => void): void };
export type GoogleDriveSdk = {
	accounts: {
		oauth2: {
			initTokenClient(options: {
				client_id: string;
				scope: string;
				callback: (response: { access_token?: string; expires_in?: number }) => void;
				error_callback: (error: { message?: string }) => void;
			}): { requestAccessToken(): void };
		};
	};
	picker: {
		PickerBuilder: new () => GooglePickerBuilder;
		DocsView: new () => GoogleDocsView;
		DocsViewMode: { LIST: string };
		Feature: { NAV_HIDDEN: string; MULTISELECT_ENABLED: string };
		Response: { ACTION: string; DOCUMENTS: string };
		Action: { PICKED: string; CANCEL: string };
		Document: { ID: string; NAME: string; MIME_TYPE: string };
	};
};

// Google Drive Picker API configuration
let API_KEY = '';
let CLIENT_ID = '';

// Function to fetch credentials from backend config
async function getCredentials() {
	const response = await fetch('/api/config');
	if (!response.ok) {
		throw new Error('Failed to fetch Google Drive credentials');
	}
	const config = await response.json();
	API_KEY = config.google_drive?.api_key;
	CLIENT_ID = config.google_drive?.client_id;

	if (!API_KEY || !CLIENT_ID) {
		throw new Error('Google Drive API credentials not configured');
	}
}
const SCOPE = ['https://www.googleapis.com/auth/drive.file'];

// Validate required credentials
const validateCredentials = () => {
	if (!API_KEY || !CLIENT_ID) {
		throw new Error('Google Drive API credentials not configured');
	}
	if (API_KEY === '' || CLIENT_ID === '') {
		throw new Error('Please configure valid Google Drive API credentials');
	}
};

let oauthToken: string | null = null;
let initialized = false;
let oauthTokenExpiresAt = 0;

export const loadGoogleDriveApi = () => {
	return new Promise((resolve, reject) => {
		if (typeof gapi === 'undefined') {
			const script = document.createElement('script');
			script.src = 'https://apis.google.com/js/api.js';
			script.onload = () => {
				// The external script assigns gapi after the undefined check above.
				(gapi as GoogleDriveLoader | undefined)?.load('picker', () => {
					resolve(true);
				});
			};

			script.onerror = reject;
			document.body.appendChild(script);
		} else {
			gapi?.load('picker', () => {
				resolve(true);
			});
		}
	});
};

export const loadGoogleAuthApi = () => {
	return new Promise((resolve, reject) => {
		if (typeof google === 'undefined') {
			const script = document.createElement('script');
			script.src = 'https://accounts.google.com/gsi/client';
			script.onload = resolve;
			script.onerror = reject;
			document.body.appendChild(script);
		} else {
			resolve(true);
		}
	});
};

export const getAuthToken = async (): Promise<string> => {
	if (!oauthToken || Date.now() >= oauthTokenExpiresAt) {
		return new Promise<string>((resolve, reject) => {
			const tokenClient = google.accounts.oauth2.initTokenClient({
				client_id: CLIENT_ID,
				scope: SCOPE.join(' '),
				callback: (response: { access_token?: string; expires_in?: number }) => {
					if (response.access_token) {
						oauthToken = response.access_token;
					oauthTokenExpiresAt = Date.now() + ((response.expires_in ?? 3600) - 60) * 1000;
						resolve(oauthToken);
					} else {
						reject(new Error('Failed to get access token'));
					}
				},
				error_callback: (error: { message?: string }) => {
					reject(new Error(error.message || 'OAuth error occurred'));
				}
			});
			tokenClient.requestAccessToken();
		});
	}
	return oauthToken;
};

const initialize = async () => {
	if (!initialized) {
		await getCredentials();
		validateCredentials();
		await Promise.all([loadGoogleDriveApi(), loadGoogleAuthApi()]);
		initialized = true;
	}
};

export type GoogleDriveFile = {
	id: string;
	name: string;
	url: string;
	blob: Blob;
	headers: { Authorization: string; Accept: string };
};

type GoogleDriveSelection = { files: File[]; errors: string[] };

async function downloadFile(doc: unknown, token: string): Promise<GoogleDriveFile> {
	if (typeof doc !== 'object' || doc === null)
		throw new Error('Required file details missing');
	const details = doc as Record<string, unknown>;
	const fileId = details[google.picker.Document.ID];
	const fileName = details[google.picker.Document.NAME];

	if (
		typeof fileId !== 'string' ||
		!fileId ||
		typeof fileName !== 'string' ||
		!fileName
	) {
		throw new Error('Required file details missing');
	}

	// Construct download URL based on MIME type
	const mimeType = details[google.picker.Document.MIME_TYPE];
	if (typeof mimeType !== 'string') throw new Error('Required file MIME type missing');

	let downloadUrl;
	let exportFormat;

	if (mimeType.includes('google-apps')) {
		// Handle Google Workspace files
		if (mimeType.includes('document')) {
			exportFormat = 'text/plain';
		} else if (mimeType.includes('spreadsheet')) {
			exportFormat = 'text/csv';
		} else if (mimeType.includes('presentation')) {
			exportFormat = 'text/plain';
		} else {
			exportFormat = 'application/pdf';
		}
		downloadUrl = `https://www.googleapis.com/drive/v3/files/${fileId}/export?mimeType=${encodeURIComponent(exportFormat)}`;
	} else {
		// Regular files use direct download URL
		downloadUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`;
	}
	// Create a Blob from the file download
	const response = await fetch(downloadUrl, {
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: '*/*'
		}
	});

	if (!response.ok) {
		const errorText = await response.text();
		console.error('Download failed:', {
			status: response.status,
			statusText: response.statusText,
			error: errorText
		});
		throw new Error(`Failed to download file (${response.status}): ${errorText}`);
	}

	const blob = await response.blob();
	return {
		id: fileId,
		name: fileName,
		url: downloadUrl,
		blob: blob,
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: '*/*'
		}
	};
}

export function createPicker(): Promise<GoogleDriveFile | null>;
export function createPicker(maxCount: number | undefined): Promise<GoogleDriveSelection | null>;
export async function createPicker(maxCount?: number): Promise<GoogleDriveFile | GoogleDriveSelection | null> {
	const multiple = arguments.length > 0;
	try {
		console.log('Initializing Google Drive Picker...');
		await initialize();
		console.log('Getting auth token...');
		const token = await getAuthToken();
		if (!token) {
			console.error('Failed to get OAuth token');
			throw new Error('Unable to get OAuth token');
		}
		console.log('Auth token obtained successfully');

		return await new Promise<GoogleDriveFile | GoogleDriveSelection | null>((resolve, reject) => {
			const picker = new google.picker.PickerBuilder()
				.enableFeature(google.picker.Feature.NAV_HIDDEN)
				.enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
				.addView(
					new google.picker.DocsView()
						.setMode(google.picker.DocsViewMode.LIST)
						.setIncludeFolders(false)
						.setSelectFolderEnabled(false)
						.setMimeTypes(
							'application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.google-apps.document,application/vnd.google-apps.spreadsheet,application/vnd.google-apps.presentation'
						)
				)
				.setOAuthToken(token)
				.setDeveloperKey(API_KEY)
				// drive.file only grants access to picked files when the picker knows the project number
				.setAppId(CLIENT_ID.split('-')[0])
				.setCallback(async (data) => {
					if (data[google.picker.Response.ACTION] === google.picker.Action.PICKED) {
						try {
							const documents = data[google.picker.Response.DOCUMENTS];
							if (!Array.isArray(documents) || !documents.length) {
								reject(new Error('Required file details missing'));
								return;
							}
							if (!multiple) {
								resolve(await downloadFile(documents[0], token));
								return;
							}
							const files: File[] = [];
							const errors: string[] = [];
							for (const doc of documents) {
								try {
									const { blob, name } = await downloadFile(doc, token);
									files.push(new File([blob], name, { type: blob.type }));
								} catch (error) {
									errors.push(error instanceof Error ? error.message : String(error));
								}
							}
							resolve({ files, errors });
						} catch (error) {
							reject(error);
						}
					} else if (data[google.picker.Response.ACTION] === google.picker.Action.CANCEL) {
						resolve(null);
					}
				});
			if (maxCount) picker.setMaxItems(maxCount);
			picker.build().setVisible(true);
		});
	} catch (error) {
		console.error('Google Drive Picker error:', error);
		throw error;
	}
}
