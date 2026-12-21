import React, { useState } from "react";
import TableComponent from "../components/TableComponent";
import { useAdminPage } from "../useAdminPage.js";

const Users = ({ isDarkMode }) => {
  const [page, setPage] = useState(1);
  const result = useAdminPage("users", page);
  // Define the columns for the users table
  const usersColumns = [
    { header: "Name", field: "name" },
    { header: "Email", field: "email" },
    { header: "Gender", field: "gender" },
    { header: "Location", field: "location" },
    { header: "Date", field: "createdAt" },
  ];

  // Sort users by date (latest first)

  return (
    <div className="admin-page m-1 md:m-5">
      <h2 className="admin-fade-up text-3xl font-bold mb-6 text-sky-700 dark:text-sky-400">Users</h2>
      <TableComponent
        title="Users"
        columns={usersColumns}
        data={result.data}
        loading={result.loading}
        isDarkMode={isDarkMode}
        page={page} total={result.total} onPageChange={setPage} error={result.error}
      />
    </div>
  );
};

export default Users;
