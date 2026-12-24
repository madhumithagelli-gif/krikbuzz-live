import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../../context/useAuth";
import ErrorState from "./ErrorState";
import LoadingState from "./LoadingState";

export default function ProtectedRoute({ children, role }) {
  const { user, isLoading, authError } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <LoadingState label="Restoring your session" />;
  }
  if (authError) {
    return <ErrorState message={authError} />;
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  if (role && user.role !== role) {
    return <Navigate to="/match/demo" replace />;
  }
  return children;
}
