import { PostTop } from "../../../../components/PostTop";
import { listBoards } from "../../../../server/boards";

/**
 * 없거나 그 사이 지워진 글. 글처럼 PostShell 안에 보여서, 닫으면 보던 목록으로 돌아간다.
 * 이 파일이 없으면 Next가 루트 레이아웃을 새로 그려서 PostShell이 사라진다.
 */
export default function MissingPost() {
  return (
    <article className="post">
      <PostTop weather={null} boards={listBoards()} />
      <div className="col">
        <h1 className="name" tabIndex={-1}>
          찾는 글이 없어요
        </h1>
        <div className="body">
          <p className="text">지워졌거나 주소가 잘못됐어요.</p>
        </div>
      </div>
    </article>
  );
}
