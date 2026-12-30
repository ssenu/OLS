import { HomeScreen } from "../home/HomeScreen";

/** 글 주소(/post/<id>)로 바로 들어오면 글 뒤에 첫 화면이 깔린다. */
export default function BehindPost() {
  return <HomeScreen query={new URLSearchParams()} />;
}
