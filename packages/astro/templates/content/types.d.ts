declare module 'astro:content' {
	export type ContentConfig = '@@CONTENT_CONFIG_TYPE@@';
	export type LiveContentConfig = '@@LIVE_CONTENT_CONFIG_TYPE@@';

	export interface ContentProject {
		collectionStorageDrivers: '@@CONTENT_OPTION_ENABLED@@';
		metadata:
			| InferCollectionMetadata<ContentConfig, 'build-time'>
			| InferCollectionMetadata<LiveContentConfig, 'live'>;
	}

	interface InferredDataMap {
		// @@DATA_MAP@@
	}
	export interface DataMap extends InferredDataMap {}

	export interface LiveDataMap /* @@LIVE_DATA_MAP_BASE@@ */ {}
}
