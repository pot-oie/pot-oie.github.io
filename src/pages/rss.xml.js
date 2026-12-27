import rss from '@astrojs/rss';
import { siteMidnight } from '../utils/siteDate.mjs';
import { getCollection } from 'astro:content';
import { getWatchHref, getWatchSlug, isSeasonSeriesWatchEntry } from '../domain/watch';
import { getMusicTrackAnchor } from '../domain/music';
import { SITE_TITLE, SITE_DESCRIPTION } from '../consts';
import { getBlogPostHref, getPublishedBlogPosts } from '../domain/blog';

// Shared archive URLs cannot identify individual entries. Preserve the full
// collection ID (including album directories) independently of link changes.
function recordGuid(collection, id) {
	return `<guid isPermaLink="false">passpot:${collection}:${encodeURIComponent(id)}</guid>`;
}

export async function GET(context) {
	const [posts, watches, music] = await Promise.all([
		getCollection('blog'),
		getCollection('watch'),
		getCollection('music'),
	]);
	const blog = getPublishedBlogPosts(posts);
	const reviews = new Map(
		blog.filter((post) => post.data.albumId)
			.map((post) => [post.data.albumId, getBlogPostHref(post)])
	);

	const items = [
		...blog.map((post) => ({
			title: post.data.title,
			description: post.data.description,
			pubDate: post.data.pubDate,
			link: getBlogPostHref(post),
			categories: ['Blog'],
		})),
		...watches.map((post) => {
			const hasDetail = isSeasonSeriesWatchEntry(post);
			const href = getWatchHref(post);
			return {
				title: `[观影] ${post.data.title}`,
				description: post.data.shortReview,
				pubDate: post.data.finishedDate ?? post.data.releaseDate,
				link: hasDetail ? href : new URL(`${href}#watch-${getWatchSlug(post)}`, context.site).href,
				// Retain existing permalink GUIDs for season detail pages.
				customData: hasDetail ? undefined : recordGuid('watch', post.id),
				categories: ['Watch'],
			};
		}).filter((post) => post.pubDate),
		...music.map((post) => ({
			title: `[听歌] ${post.data.title} - ${post.data.artist}`,
			description: `本月听了：${post.data.title}`,
			pubDate: post.data.recordedAt,
			link: post.data.albumId
				? reviews.get(post.data.albumId) ?? '/music/'
				: new URL(`/music/#${getMusicTrackAnchor(post.id)}`, context.site).href,
			customData: recordGuid('music', post.id),
			categories: ['Music'],
		})),
	];

	items.sort((a, b) => b.pubDate.valueOf() - a.pubDate.valueOf());

	return rss({
		title: SITE_TITLE,
		description: SITE_DESCRIPTION,
		site: context.site,
		items: items.map((item) => ({ ...item, pubDate: new Date(siteMidnight(item.pubDate)) })),
	});
}
