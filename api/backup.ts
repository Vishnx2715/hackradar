import { endpoint } from "../server/endpoint.js";
import { GET, POST } from "../app/api/backup/route.js";
export default endpoint({ GET, POST }, false, false, true);
