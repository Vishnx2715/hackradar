import { endpoint } from "../server/endpoint.js";
import { GET, POST } from "../app/api/discover/route.js";
export default endpoint({ GET, POST }, true);
