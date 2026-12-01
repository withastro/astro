import { Worker } from 'node:worker_threads';
import {
	getRenderCollectors,
	type RenderCollectors,
} from '@astrojs/runtime/_internal/core/render-scope/scope.js';
import type { RouteData } from '../../types/public/internal.js';
import type {
	PrerenderRenderMetadata,
	PrerenderResult,
	StaticPathsMetadata,
	StaticPathsResult,
} from '../../types/public/integrations.js';
import { deserializeRouteData } from '../app/manifest.js';
import { getRouteCacheKey } from '../render/route-cache.js';
import type { AstroLoggerMessage } from '../logger/core.js';
import { getUrlForPath } from './common.js';
import type { PrerenderAppOptions } from './prerender-app.js';
import type { StaticBuildOptions } from './types.js';

export interface SerializedWorkerError {
	message: string;
	name?: string;
	stack?: string;
	type?: string;
	title?: string;
	hint?: string;
	frame?: string;
	loc?: unknown;
	id?: string;
}

interface RenderWorkerRequest {
	type: 'render';
	id: number;
	url: string;
	routeId: number;
	routeData?: string;
	staticPath?: string;
}

interface DiscoverWorkerRequest {
	type: 'discover';
	id: number;
}

export type PrerenderWorkerRequest = RenderWorkerRequest | DiscoverWorkerRequest;

export interface SerializedRoute {
	id: number;
	data: string;
}

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

export interface DiscoveredPath {
	pathname: string;
	routeId: number;
	cacheKey?: string;
	staticPath?: string;
}

export type WorkerMessage = {
	buildMetadata?: StaticPathsMetadata;
} & (
	| { type: 'ready' }
	| { type: 'log'; log: AstroLoggerMessage }
	| { type: 'startup-error'; error: SerializedWorkerError }
	| {
			type: 'paths';
			id: number;
			paths: DiscoveredPath[];
			routes: SerializedRoute[];
			metadata?: StaticPathsMetadata;
	  }
	| {
			type: 'result';
			id: number;
			response: {
				body: ArrayBuffer | null;
				status: number;
				statusText: string;
				headers: [string, string][];
			};
			metadata?: PrerenderRenderMetadata;
	  }
	| {
			type: 'error';
			id: number;
			error: SerializedWorkerError;
	  }
);

type WorkerResponse = Extract<WorkerMessage, { id: number }>;

interface RenderJob {
	url: string;
	route: SerializedRoute;
	staticPath: string | undefined;
	discoveryWorkerOnly: boolean;
	resolve: (result: PrerenderResult) => void;
	reject: (error: Error) => void;
}

interface WorkerState {
	worker: Worker;
	failed: boolean;
	active: number;
	knownRouteIds: Set<number>;
}

interface InFlightRequest {
	worker: WorkerState;
	resolve: (message: WorkerResponse) => void;
	reject: (error: Error) => void;
}

function deserializeError(serialized: SerializedWorkerError): Error {
	return Object.assign(new Error(serialized.message), serialized);
}

/** Renders pages in `build.workers` worker threads, each running `build.concurrency` pages at once. */
export class PrerenderWorkerPool {
	#workers: WorkerState[] = [];
	#queue: RenderJob[] = [];
	#inFlight = new Map<number, InFlightRequest>();
	#nextRequestId = 1;
	#routes = new Map<string, SerializedRoute>();
	#staticPathsByRequest = new Map<string, string>();
	#closing = false;
	readonly #workerConcurrency: number;
	readonly #appOptions: PrerenderAppOptions;
	readonly #options: StaticBuildOptions;
	readonly #buildCollectors: RenderCollectors | undefined;

	constructor(appOptions: PrerenderAppOptions, options: StaticBuildOptions) {
		this.#workerConcurrency = options.settings.config.build.concurrency;
		this.#appOptions = appOptions;
		this.#options = options;
		// Worker images resolved outside of a render belong with the build's own.
		this.#buildCollectors = getRenderCollectors();
	}

	async start() {
		const { workers } = this.#options.settings.config.build;
		try {
			await Promise.all(Array.from({ length: workers }, () => this.#startWorker()));
		} catch (error) {
			await this.close();
			throw error;
		}
	}

	async getStaticPaths(): Promise<StaticPathsResult> {
		const discoveryWorker = this.#workers[0];
		const result = await this.#send(discoveryWorker, { type: 'discover' });
		if (result.type !== 'paths') throw new Error(`Unexpected worker message: ${result.type}`);

		const routes = new Map<number, RouteData>();
		for (const serialized of result.routes) {
			const route = deserializeRouteData(JSON.parse(serialized.data));
			routes.set(serialized.id, route);
			this.#routes.set(getRouteCacheKey(route), serialized);
			discoveryWorker.knownRouteIds.add(serialized.id);
		}
		const { config } = this.#options.settings;
		const paths = result.paths.map((path) => {
			const route = routes.get(path.routeId)!;
			if (path.staticPath) {
				const url = getUrlForPath(
					path.pathname,
					config.base,
					this.#options.origin,
					config.build.format,
					config.trailingSlash,
					route.type,
					route.isIndex,
				);
				this.#staticPathsByRequest.set(`${path.routeId}:${url.href}`, path.staticPath);
			}
			return { pathname: path.pathname, route, cacheKey: path.cacheKey };
		});
		return { paths, metadata: result.metadata };
	}

	render(request: Request, routeData: RouteData): Promise<PrerenderResult> {
		const route = this.#routes.get(getRouteCacheKey(routeData));
		if (!route) {
			return Promise.reject(
				new Error(`Route ${routeData.route} was not returned by getStaticPaths()`),
			);
		}
		const key = `${route.id}:${request.url}`;
		const staticPath = this.#staticPathsByRequest.get(key);
		this.#staticPathsByRequest.delete(key);
		return new Promise((resolve, reject) => {
			this.#queue.push({
				url: request.url,
				route,
				staticPath,
				discoveryWorkerOnly: !routeData.pathname && !staticPath,
				resolve,
				reject,
			});
			this.#pump();
		});
	}

	async close() {
		this.#closing = true;
		const error = new Error('The prerender worker pool was closed');
		for (const job of this.#queue.splice(0)) job.reject(error);
		for (const request of this.#inFlight.values()) request.reject(error);
		this.#inFlight.clear();
		await Promise.all(this.#workers.map(({ worker }) => worker.terminate()));
		this.#workers = [];
	}

	async #startWorker() {
		const worker = new Worker(new URL('./prerender-worker.js', import.meta.url), {
			workerData: this.#appOptions,
		});
		const state: WorkerState = {
			worker,
			failed: false,
			active: 0,
			knownRouteIds: new Set(),
		};
		this.#workers.push(state);

		await new Promise<void>((resolve, reject) => {
			worker.on('message', (message: WorkerMessage) => {
				this.#addBuildMetadata(message.buildMetadata);
				switch (message.type) {
					case 'ready':
						resolve();
						return;
					case 'startup-error':
						state.failed = true;
						reject(deserializeError(message.error));
						return;
					case 'log':
						this.#options.logger.options.destination.write(message.log);
						return;
					case 'paths':
					case 'result':
					case 'error':
						this.#settle(state, message);
				}
			});
			worker.on('error', (error) => {
				reject(error);
				this.#failWorker(state, error);
			});
			worker.on('exit', (code) => {
				const error = new Error(`Prerender worker exited unexpectedly with code ${code}`);
				reject(error);
				if (!this.#closing) this.#failWorker(state, error);
			});
		});
	}

	#settle(state: WorkerState, message: WorkerResponse) {
		const request = this.#inFlight.get(message.id);
		if (!request) return;
		this.#inFlight.delete(message.id);
		state.active--;
		if (message.type === 'error') request.reject(deserializeError(message.error));
		else request.resolve(message);
		this.#pump();
	}

	#send(state: WorkerState, request: WithoutId<PrerenderWorkerRequest>): Promise<WorkerResponse> {
		const id = this.#nextRequestId++;
		return new Promise((resolve, reject) => {
			state.worker.postMessage({ ...request, id });
			state.active++;
			this.#inFlight.set(id, { worker: state, resolve, reject });
		});
	}

	#addBuildMetadata(metadata: StaticPathsMetadata | undefined) {
		if (metadata?.staticImages) this.#buildCollectors?.staticImages?.push(...metadata.staticImages);
		for (const image of metadata?.referencedImages ?? []) {
			this.#buildCollectors?.referencedImages?.add(image);
		}
	}

	#failWorker(state: WorkerState, error: Error) {
		if (state.failed) return;
		state.failed = true;
		for (const [id, request] of this.#inFlight) {
			if (request.worker !== state) continue;
			this.#inFlight.delete(id);
			request.reject(error);
		}
		const discoveryWorkerFailed = state === this.#workers[0];
		const allFailed = this.#workers.every((worker) => worker.failed);
		this.#queue = this.#queue.filter((job) => {
			if (!allFailed && !(discoveryWorkerFailed && job.discoveryWorkerOnly)) return true;
			job.reject(error);
			return false;
		});
		this.#pump();
	}

	#pump() {
		if (this.#closing) return;
		this.#queue = this.#queue.filter((job) => {
			const state = this.#pickWorker(job);
			if (!state) return true;
			this.#assign(state, job);
			return false;
		});
	}

	#pickWorker(job: RenderJob): WorkerState | undefined {
		const [discoveryWorker, ...renderWorkers] = this.#workers;
		const available = (state: WorkerState) =>
			!state.failed && state.active < this.#workerConcurrency;
		if (!job.discoveryWorkerOnly) {
			let best: WorkerState | undefined;
			for (const state of renderWorkers) {
				if (available(state) && (!best || state.active < best.active)) best = state;
			}
			if (best) return best;
		}
		return available(discoveryWorker) ? discoveryWorker : undefined;
	}

	#assign(state: WorkerState, job: RenderJob) {
		const isDiscoveryWorker = state === this.#workers[0];
		const request: WithoutId<RenderWorkerRequest> = {
			type: 'render',
			url: job.url,
			routeId: job.route.id,
			routeData: state.knownRouteIds.has(job.route.id) ? undefined : job.route.data,
			// The discovery worker already holds every item in its route cache.
			staticPath: isDiscoveryWorker ? undefined : job.staticPath,
		};
		state.knownRouteIds.add(job.route.id);
		this.#send(state, request)
			.then((message) => {
				if (message.type !== 'result')
					throw new Error(`Unexpected worker message: ${message.type}`);
				const { body, ...init } = message.response;
				job.resolve({ response: new Response(body, init), metadata: message.metadata });
			})
			.catch(job.reject);
	}
}
