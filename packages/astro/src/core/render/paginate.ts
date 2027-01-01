import type {
	Page,
	PaginateFunction,
	PaginateOptions,
	Params,
	Props,
} from '../../types/public/common.js';
import type { AstroConfig } from '../../types/public/index.js';
import type { RouteData } from '../../types/public/internal.js';
import { AstroError, AstroErrorData } from '@astrojs/runtime/_internal/core/errors/index.js';
import { joinPaths } from '../path.js';
import { getRouteGenerator } from '../routing/generator.js';

export function generatePaginateFunction(
	routeMatch: RouteData,
	base: AstroConfig['base'],
	trailingSlash: AstroConfig['trailingSlash'],
): (...args: Parameters<PaginateFunction>) => ReturnType<PaginateFunction> {
	return function paginateUtility(
		data: readonly any[],
		args: PaginateOptions<Props, Params> = {},
	): ReturnType<PaginateFunction> {
		const generate = getRouteGenerator(routeMatch.segments, trailingSlash);
		let { pageSize: _pageSize, params: _params, props: _props, format: _format } = args;
		if (
			_pageSize !== undefined &&
			_pageSize !== Number.POSITIVE_INFINITY &&
			(!Number.isInteger(_pageSize) || _pageSize < 1)
		) {
			throw new Error(
				`Invalid pageSize: ${_pageSize}. pageSize must be a positive integer or Infinity.`,
			);
		}
		const pageSize = _pageSize ?? 10;
		const paramName = 'page';
		const additionalParams = _params || {};
		const additionalProps = _props || {};
		const formatUrl = _format || ((url: string) => url);
		let includesFirstPageNumber: boolean;
		if (routeMatch.params.includes(`...${paramName}`)) {
			includesFirstPageNumber = false;
		} else if (routeMatch.params.includes(`${paramName}`)) {
			includesFirstPageNumber = true;
		} else {
			throw new AstroError({
				...AstroErrorData.PageNumberParamNotFound,
				message: AstroErrorData.PageNumberParamNotFound.message(paramName),
			});
		}
		const lastPage = Math.max(1, Math.ceil(data.length / pageSize));

		const result = [...Array(lastPage).keys()].map((num) => {
			const pageNum = num + 1;
			const start = pageSize === Number.POSITIVE_INFINITY ? 0 : (pageNum - 1) * pageSize; // currentPage is 1-indexed
			const end = Math.min(start + pageSize, data.length);
			const params = {
				...additionalParams,
				[paramName]: includesFirstPageNumber || pageNum > 1 ? String(pageNum) : undefined,
			};
			const current = formatUrl(addRouteBase(generate({ ...params }), base));
			const next =
				pageNum === lastPage
					? undefined
					: formatUrl(addRouteBase(generate({ ...params, page: String(pageNum + 1) }), base));
			const prev =
				pageNum === 1
					? undefined
					: formatUrl(
							addRouteBase(
								generate({
									...params,
									page:
										!includesFirstPageNumber && pageNum - 1 === 1 ? undefined : String(pageNum - 1),
								}),
								base,
							),
						);
			const first =
				pageNum === 1
					? undefined
					: formatUrl(
							addRouteBase(
								generate({
									...params,
									page: includesFirstPageNumber ? '1' : undefined,
								}),
								base,
							),
						);
			const last =
				pageNum === lastPage
					? undefined
					: formatUrl(addRouteBase(generate({ ...params, page: String(lastPage) }), base));
			return {
				params,
				props: {
					...additionalProps,
					page: {
						data: data.slice(start, end),
						start,
						end: end - 1,
						size: pageSize,
						total: data.length,
						currentPage: pageNum,
						lastPage: lastPage,
						url: { current, next, prev, first, last },
					} as Page,
				},
			};
		});
		return result;
	};
}

function addRouteBase(route: string, base: AstroConfig['base']) {
	// `routeMatch.generate` avoids appending `/`
	// unless `trailingSlash: 'always'` is configured.
	// This means an empty string is possible for the index route.
	let routeWithBase = joinPaths(base, route);
	if (routeWithBase === '') routeWithBase = '/';
	return routeWithBase;
}
