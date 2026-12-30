import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PostView } from "../../../../components/PostView";
import { photoUrl } from "../../../../lib/photo-url";
import { listBoards } from "../../../../server/boards";
import { env } from "../../../../server/env";
import { photoSizes } from "../../../../server/photos";
import { blockPhotoIds, coverOf, excerptOf, getPost, neighbors } from "../../../../server/posts";
import { currentUser } from "../../../../server/session";

type Props = { params: Promise<{ id: string }> };

const absolute = (path: string) => new URL(path, env().siteUrl).href;

/** 카카오톡 같은 곳에 링크를 보냈을 때의 미리보기. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = getPost((await params).id);
  if (!post) return {};
  const title = post.title;
  const description = excerptOf(post.blocks) || undefined;
  const cover = coverOf(post);
  const size = cover === null ? undefined : photoSizes([cover]).get(cover);
  return {
    title,
    description,
    openGraph: {
      type: "article",
      url: absolute(`/post/${post.id}`),
      title,
      description,
      images: cover !== null && size ? [{ url: absolute(photoUrl(cover, "view")), ...size }] : [],
    },
  };
}

export default async function PostPage({ params }: Props) {
  const post = getPost((await params).id);
  if (!post) notFound();
  return (
    <PostView
      post={post}
      boardName={listBoards().find((board) => board.id === post.boardId)!.name}
      sizes={photoSizes(blockPhotoIds(post.blocks))}
      neighbors={neighbors(post.id)}
      canEdit={(await currentUser()) !== null}
    />
  );
}
