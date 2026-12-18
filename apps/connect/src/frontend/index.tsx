import { StrictMode } from "react";
import ForgeReconciler, { Text } from "@forge/react";

const AdminPage = () => <Text>Lucius Connect admin</Text>;

ForgeReconciler.render(
  <StrictMode>
    <AdminPage />
  </StrictMode>,
);
