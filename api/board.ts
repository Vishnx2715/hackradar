import { endpoint } from "../server/endpoint.js";
import { GET, PATCH, PUT } from "../app/api/board/route.js";
export default endpoint({ GET, PATCH, PUT });
