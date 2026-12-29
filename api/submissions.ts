import { endpoint } from "../server/endpoint.js";
import { GET, POST, PATCH } from "../app/api/submissions/route.js";
export default endpoint({ GET, POST, PATCH }, true);
