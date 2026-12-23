import { endpoint } from "../server/endpoint.js";
import { GET, PUT, DELETE } from "../app/api/drafts/route.js";
export default endpoint({ GET, PUT, DELETE });
