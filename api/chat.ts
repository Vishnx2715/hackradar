import { endpoint } from "../server/endpoint.js";
import { GET, POST, DELETE } from "../app/api/chat/route.js";
export default endpoint({ GET, POST, DELETE }, false, true);
